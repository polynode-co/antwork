import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, getAdminStorage, canSignUrls } from '@/lib/firebase-admin';
import { Readable } from 'node:stream';
import { capByteRange, parseByteRange } from '@/lib/media/range';

export const dynamic = 'force-dynamic';

/**
 * Only ever redirect back to Google Storage hosts. The error fallbacks below
 * echo the caller-supplied `url` into a 302 — without this guard that is an
 * open redirect (phishing pivot).
 */
function isAllowedRedirectTarget(raw: string | null): raw is string {
  if (!raw) return false;
  try {
    const u = new URL(raw);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'firebasestorage.googleapis.com' ||
        u.hostname === 'storage.googleapis.com')
    );
  } catch {
    // error-reporting: log-only — this is the allowlist predicate; an
    // unparseable URL is simply not allowed.
    return false;
  }
}

// In-memory cache for proxied files (survives across requests in the same server process)
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_CACHE_SIZE = 50; // Max cached files to prevent unbounded memory growth

/**
 * Files above this size are streamed from Storage, never held in memory.
 * Buffering them failed: one large video, read whole into a
 * 1 GiB instance and then cached, ran it out of memory (Cloud Run answered
 * 503) or produced a response over Cloud Run's 32 MiB buffered-response limit
 * (500). Fifty cached files of that size would never fit, so only images and
 * short clips stay in the cache.
 */
const MAX_BUFFERED_BYTES = 8 * 1024 * 1024;

/** Most bytes one streamed range response carries; the player asks for the rest. */
const MAX_RANGE_BYTES = 8 * 1024 * 1024;

/**
 * Most bytes one range answer from the in-memory copy carries. A thumbnail's
 * `preload="metadata"` opens with `bytes=0-`, and answering that with the rest
 * of an 8 MB clip sent a phone about 1 GB for one page of the media library
 * (#3383). The header and first frame sit well inside 1 MB on what users
 * upload; playback asks for the next piece, served from memory.
 */
const MAX_BUFFERED_RANGE_BYTES = 1024 * 1024;

/**
 * How long a redirect to a signed Storage URL stays valid, and how long the
 * browser may reuse the redirect itself (shorter, so it never follows one that
 * has expired).
 */
const SIGNED_URL_TTL_MS = 60 * 60 * 1000;
const SIGNED_REDIRECT_MAX_AGE_S = 50 * 60;

/**
 * A large file is handed to Storage instead of streamed through this route.
 *
 * Streaming kept every second of a video playback on Cloud Run: each Range
 * request held an instance and its CPU, and the bytes left as Cloud Run egress
 * (one user's session sent hundreds of requests here in minutes,
 * many of them 206 ranges). A 302 to a V4 signed URL lets the browser
 * range-read the bucket directly. The bucket's CORS already allows the app's
 * origin (the infrastructure repo), so `crossOrigin="anonymous"` previews
 * keep working. Null when this runtime cannot sign (a local user credential),
 * and the caller streams as before.
 */
async function signedReadUrl(path: string): Promise<string | null> {
  if (!(await canSignUrls())) return null;
  try {
    const [url] = await getAdminStorage().bucket().file(path).getSignedUrl({
      action: 'read',
      expires: Date.now() + SIGNED_URL_TTL_MS,
      version: 'v4',
    });
    return url;
  } catch (error) {
    // error-reporting: log-only — streaming below serves the same bytes.
    console.warn('[image-proxy] signing failed, streaming instead', error);
    return null;
  }
}

interface CacheEntry {
  buffer: Uint8Array;
  contentType: string;
  timestamp: number;
}

const fileCache = new Map<string, CacheEntry>();

// Deduplication: if the same path is already being fetched, share the promise
const inflightRequests = new Map<string, Promise<CacheEntry>>();

function evictStaleEntries() {
  const now = Date.now();
  const keysToDelete: string[] = [];
  fileCache.forEach((entry, key) => {
    if (now - entry.timestamp > CACHE_TTL_MS) {
      keysToDelete.push(key);
    }
  });
  keysToDelete.forEach(key => fileCache.delete(key));

  // If still over limit, evict oldest entries
  if (fileCache.size > MAX_CACHE_SIZE) {
    const sorted = Array.from(fileCache.entries()).sort((a, b) => a[1].timestamp - b[1].timestamp);
    const toEvict = sorted.slice(0, fileCache.size - MAX_CACHE_SIZE);
    toEvict.forEach(([key]) => fileCache.delete(key));
  }
}

function contentTypeFor(path: string, declared: string | undefined): string {
  if (declared) return declared;
  const ext = path.split('.').pop()?.toLowerCase();
  const mimeTypes: Record<string, string> = {
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'png': 'image/png',
    'gif': 'image/gif',
    'webp': 'image/webp',
    'svg': 'image/svg+xml',
    'mp4': 'video/mp4',
    'mov': 'video/quicktime',
    'avi': 'video/x-msvideo',
    'webm': 'video/webm',
    'mkv': 'video/x-matroska',
    'pdf': 'application/pdf',
  };
  return mimeTypes[ext || ''] || 'application/octet-stream';
}

interface StorageObject {
  size: number;
  contentType: string;
}

/** Size and type, or null when the object does not exist. */
async function statFile(path: string): Promise<StorageObject | null> {
  const file = getAdminStorage().bucket().file(path);
  try {
    const [metadata] = await file.getMetadata();
    return {
      size: Number(metadata.size ?? 0),
      contentType: contentTypeFor(path, metadata.contentType),
    };
  } catch (error) {
    // error-reporting: log-only — a missing object is the 404 answer; anything
    // else is rethrown to the route's handler.
    if ((error as { code?: number }).code === 404) return null;
    throw error;
  }
}

async function fetchAndCache(path: string, stat: StorageObject): Promise<CacheEntry> {
  const [fileBuffer] = await getAdminStorage().bucket().file(path).download();

  const entry: CacheEntry = {
    buffer: new Uint8Array(fileBuffer),
    contentType: stat.contentType,
    timestamp: Date.now(),
  };

  evictStaleEntries();
  fileCache.set(path, entry);

  return entry;
}

async function getFile(path: string, stat: StorageObject): Promise<CacheEntry> {
  // Check cache first
  const cached = fileCache.get(path);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached;
  }

  // Deduplicate concurrent requests for the same path
  const inflight = inflightRequests.get(path);
  if (inflight) {
    return inflight;
  }

  const promise = fetchAndCache(path, stat).finally(() => {
    inflightRequests.delete(path);
  });
  inflightRequests.set(path, promise);
  return promise;
}

/**
 * Proxy endpoint for Firebase Storage and Google Cloud Storage media (images and videos)
 * Generates signed URLs or proxies content for storage media to avoid authentication issues
 * Usage:
 *   /api/image/proxy?url=https://firebasestorage.googleapis.com/...
 *   /api/image/proxy?url=https://storage.googleapis.com/...
 */
export async function GET(request: NextRequest) {
  try {
    // Initialize Firebase Admin
    initializeAdmin();

    const { searchParams } = new URL(request.url);
    let imageUrl = searchParams.get('url');

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'Image URL is required' },
        { status: 400 }
      );
    }

    // Handle old proxy URLs that contain nested Storage URLs
    // Example: https://ngrok.../api/image/proxy?url=https://firebasestorage.googleapis.com/...
    if (imageUrl.includes('/api/image/proxy')) {
      try {
        const nestedUrl = new URL(imageUrl);
        const nestedUrlParam = nestedUrl.searchParams.get('url');
        if (nestedUrlParam) {
          imageUrl = nestedUrlParam;
        }
      } catch {
        // error-reporting: log-only — a URL that will not parse is handled by the
        // fallback below
        // If URL parsing fails, try to extract Storage URL from the string
        const storageUrlMatch = imageUrl.match(/https:\/\/(firebasestorage|storage)\.googleapis\.com\/[^\s&]+/);
        if (storageUrlMatch) {
          imageUrl = storageUrlMatch[0];
        }
      }
    }

    let path: string;

    // Check if it's a Firebase Storage URL
    // Format: https://firebasestorage.googleapis.com/v0/b/bucket-name/o/path%2Fto%2Ffile.webp?alt=media&token=...
    const firebasePathMatch = imageUrl.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/(.+?)(\?|$)/);

    // Check if it's a Google Cloud Storage URL
    // Format: https://storage.googleapis.com/bucket-name/path/to/file.webp
    const gcsPathMatch = imageUrl.match(/storage\.googleapis\.com\/[^/]+\/(.+?)(\?|$)/);

    if (firebasePathMatch && firebasePathMatch[1]) {
      path = decodeURIComponent(firebasePathMatch[1]);
    } else if (gcsPathMatch && gcsPathMatch[1]) {
      path = decodeURIComponent(gcsPathMatch[1]);
    } else {
      return NextResponse.json(
        { error: 'Invalid Storage URL format. Expected Firebase Storage or Google Cloud Storage URL.' },
        { status: 400 }
      );
    }

    try {
      const cached = fileCache.get(path);
      const stat = cached && Date.now() - cached.timestamp < CACHE_TTL_MS
        ? { size: cached.buffer.byteLength, contentType: cached.contentType }
        : await statFile(path);
      if (!stat) {
        throw new Error('FILE_NOT_FOUND');
      }

      if (stat.size > MAX_BUFFERED_BYTES) {
        const signed = await signedReadUrl(path);
        if (signed) {
          return NextResponse.redirect(signed, {
            status: 302,
            headers: { 'Cache-Control': `private, max-age=${SIGNED_REDIRECT_MAX_AGE_S}` },
          });
        }
        return streamFile(path, stat, request.headers.get('range'));
      }

      const entry = await getFile(path, stat);
      const size = entry.buffer.byteLength;

      // Range support is what makes a video render. Chrome asks for
      // `bytes=0-`, and a 200 without `Accept-Ranges` tells it the resource
      // cannot be seeked — so the seek-to-first-frame in the composer never
      // lands and the tile paints an empty box. The bytes are already in
      // memory; serving a slice costs nothing.
      const parsed = parseByteRange(request.headers.get('range'), size);
      const range = parsed && parsed !== 'unsatisfiable'
        ? capByteRange(parsed, MAX_BUFFERED_RANGE_BYTES)
        : parsed;

      const baseHeaders: Record<string, string> = {
        'Content-Type': entry.contentType,
        'Cache-Control': 'public, max-age=86400, s-maxage=86400', // Cache for 24 hours
        'Access-Control-Allow-Origin': '*', // Allow CORS
        'Accept-Ranges': 'bytes',
      };

      if (range === 'unsatisfiable') {
        return new NextResponse(null, {
          status: 416,
          headers: { ...baseHeaders, 'Content-Range': `bytes */${size}` },
        });
      }

      if (range) {
        const slice = entry.buffer.subarray(range.start, range.end + 1);
        return new NextResponse(slice as unknown as BodyInit, {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
            'Content-Length': String(slice.byteLength),
          },
        });
      }

      return new NextResponse(entry.buffer as unknown as BodyInit, {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(size) },
      });
    } catch (downloadError) {
      if (downloadError instanceof Error && downloadError.message === 'FILE_NOT_FOUND') {
        return NextResponse.json(
          { error: 'File not found in storage' },
          { status: 404 }
        );
      }
      console.error('Error downloading file:', downloadError);
      // Last resort: redirect to original URL (Storage hosts only).
      if (isAllowedRedirectTarget(imageUrl)) {
        return NextResponse.redirect(imageUrl, {
          status: 302,
          headers: {
            'Cache-Control': 'public, max-age=86400, s-maxage=86400',
          },
        });
      }
      throw downloadError;
    }
  } catch (error) {
    // error-reporting: log-only — a URL that will not parse is handled by the
    // fallback below
    console.error('Error proxying image:', error);

    // Final fallback: redirect to the original URL (Storage hosts only).
    const { searchParams: errorSearchParams } = new URL(request.url);
    const fallbackUrl = errorSearchParams.get('url');

    if (isAllowedRedirectTarget(fallbackUrl)) {
      return NextResponse.redirect(fallbackUrl, {
        status: 302,
      });
    }

    return NextResponse.json(
      { error: 'Failed to proxy image' },
      { status: 500 }
    );
  }
}

/**
 * Serve a large object straight from Storage, one capped range at a time.
 * Nothing is buffered: the Storage read stream is piped into the response.
 */
function streamFile(path: string, stat: StorageObject, rangeHeader: string | null): NextResponse {
  const headers: Record<string, string> = {
    'Content-Type': stat.contentType,
    'Cache-Control': 'public, max-age=86400, s-maxage=86400',
    'Access-Control-Allow-Origin': '*',
    'Accept-Ranges': 'bytes',
  };

  const parsed = parseByteRange(rangeHeader, stat.size);
  if (parsed === 'unsatisfiable') {
    return new NextResponse(null, {
      status: 416,
      headers: { ...headers, 'Content-Range': `bytes */${stat.size}` },
    });
  }

  // Without a Range header the whole file is the answer, still streamed.
  const range = parsed ? capByteRange(parsed, MAX_RANGE_BYTES) : { start: 0, end: stat.size - 1 };
  const stream = getAdminStorage().bucket().file(path).createReadStream({
    start: range.start,
    end: range.end,
    validation: false,
  });
  const body = Readable.toWeb(stream) as ReadableStream<Uint8Array>;
  const length = range.end - range.start + 1;

  if (!parsed) {
    return new NextResponse(body, {
      status: 200,
      headers: { ...headers, 'Content-Length': String(length) },
    });
  }
  return new NextResponse(body, {
    status: 206,
    headers: {
      ...headers,
      'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
      'Content-Length': String(length),
    },
  });
}
