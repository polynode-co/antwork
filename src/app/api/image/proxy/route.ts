import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, getAdminStorage } from '@/lib/firebase-admin';
import { parseByteRange } from '@/lib/media/range';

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

async function fetchAndCache(path: string): Promise<CacheEntry> {
  const bucket = getAdminStorage().bucket();
  const file = bucket.file(path);

  const [exists] = await file.exists();
  if (!exists) {
    throw new Error('FILE_NOT_FOUND');
  }

  const [fileBuffer] = await file.download();
  const [metadata] = await file.getMetadata();
  let contentType = metadata.contentType;

  if (!contentType) {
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
    contentType = mimeTypes[ext || ''] || 'application/octet-stream';
  }

  const entry: CacheEntry = {
    buffer: new Uint8Array(fileBuffer),
    contentType,
    timestamp: Date.now(),
  };

  evictStaleEntries();
  fileCache.set(path, entry);

  return entry;
}

async function getFile(path: string): Promise<CacheEntry> {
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

  const promise = fetchAndCache(path).finally(() => {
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
      const entry = await getFile(path);
      const size = entry.buffer.byteLength;

      // Range support is what makes a video render. Chrome asks for
      // `bytes=0-`, and a 200 without `Accept-Ranges` tells it the resource
      // cannot be seeked — so the seek-to-first-frame in the composer never
      // lands and the tile paints an empty box. The bytes are already in
      // memory; serving a slice costs nothing.
      const range = parseByteRange(request.headers.get('range'), size);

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
