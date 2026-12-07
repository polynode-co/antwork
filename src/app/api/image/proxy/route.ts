import { NextRequest, NextResponse } from 'next/server';
import { initializeAdmin, getAdminStorage, canSignUrls } from '@/lib/firebase-admin';
import { Readable } from 'node:stream';
import { capByteRange, parseByteRange } from '@/lib/media/range';
import { parseThumbnailWidth, thumbnailSize, type ThumbnailWidth } from '@/lib/media/thumbnail';
import { SERVED_MEDIA_HEADERS, SVG_TYPE, bareContentType, isProxyablePath, servedMediaType } from '@/lib/media/served-media';
import sharp from 'sharp';
import { limitByIp } from '@/lib/ip-rate-limit';
import { STORAGE_EMULATOR_ORIGIN, isStorageDownloadOrigin, storageEmulatorOn } from '@/lib/media/storage-origin';

export const dynamic = 'force-dynamic';

/**
 * Requests one IP may make per minute. Generous: a media grid asks for 48
 * thumbnails at once and a playing video sends a run of range requests, so
 * this only stops a script hammering the route, not a person browsing.
 */
const PER_IP = { count: 600, windowMs: 60 * 1000 };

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
      isStorageDownloadOrigin(u) ||
      (u.protocol === 'https:' && u.hostname === 'storage.googleapis.com')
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
  generation?: string;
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
    'avif': 'image/avif',
    'apng': 'image/apng',
    'heic': 'image/heic',
    'svg': 'image/svg+xml',
    'mp4': 'video/mp4',
    'm4v': 'video/x-m4v',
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
  /** Storage's version of the object; a stored thumbnail is made from exactly this one. */
  generation?: string;
}

/** Size and type, or null when the object does not exist. */
async function statFile(path: string): Promise<StorageObject | null> {
  const file = getAdminStorage().bucket().file(path);
  try {
    const [metadata] = await file.getMetadata();
    return {
      size: Number(metadata.size ?? 0),
      contentType: contentTypeFor(path, metadata.contentType),
      generation: metadata.generation != null ? String(metadata.generation) : undefined,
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
    generation: stat.generation,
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
 * Thumbnails (`?w=`, #3403): grid cards get a small WebP, made here with sharp
 * and kept in memory, instead of the stored original. Chosen over the Next
 * image optimiser, whose cache is files on disk and Cloud Run's disk is memory
 * (the ISR leak), and over a copy made at upload, which every upload path and
 * every existing file would have needed.
 *
 * Each thumbnail made is also kept in Storage beside its original (#3419), so an
 * image is resized once, not once per instance and hour: a first open of the
 * library used to queue a resize per card on one instance and wait for them. A later
 * open, on any instance, reads the kept WebP (tens of KB) and resizes nothing.
 *
 * Cost: the first request for an image and width downloads the original and
 * resizes it (about 50 to 300 ms of CPU), then writes the WebP to Storage;
 * every later one is one small Storage read, or none from memory. The kept
 * copies are about 1/20 of the originals' bytes and are not library items, so
 * they count against no one's storage allowance. What leaves Cloud Run drops
 * from megabytes to tens of KB an image, and the browser keeps it for a week.
 */
const THUMBNAIL_TTL_MS = 60 * 60 * 1000;
const THUMBNAIL_CACHE_BYTES = 32 * 1024 * 1024;
const THUMBNAIL_MAX_AGE_S = 7 * 24 * 60 * 60;

/** Originals above this are served whole, as before: too big to resize in a 1 GiB instance. */
const MAX_THUMBNAIL_SOURCE_BYTES = 20 * 1024 * 1024;
/** sharp refuses a source with more pixels (about 8000 x 5000). */
const MAX_THUMBNAIL_SOURCE_PIXELS = 40_000_000;
/**
 * Resizes running at once in an instance. A grid asks for 48 images together,
 * and 48 decoded PNGs side by side would not fit in memory; the rest wait.
 */
const MAX_CONCURRENT_RESIZES = 3;
/**
 * Originals held for a resize at once, downloading or resizing. The download
 * waits on Storage, not the CPU, so the next ones are fetched while three are
 * resized; the cap keeps a grid of 20 MB files from filling memory.
 */
const MAX_HELD_ORIGINALS = 8;
const WEBP_QUALITY = 72;
/** The folder, beside an original, that holds its kept thumbnails. */
const STORED_THUMBNAIL_DIR = '.thumbnails';

interface ThumbnailEntry {
  buffer: Uint8Array;
  timestamp: number;
}

const thumbnailCache = new Map<string, ThumbnailEntry>();
let thumbnailCacheBytes = 0;
const inflightThumbnails = new Map<string, Promise<ThumbnailEntry | null>>();

/**
 * Runs at most `max` of the works given to it at once; the rest wait in order.
 * A finished work hands its slot straight to the next one, so a newcomer never
 * slips in between and runs a `max + 1`th.
 */
function createLimiter(max: number) {
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function limit<T>(work: () => Promise<T>): Promise<T> {
    if (active < max) active += 1;
    else await new Promise<void>((resolve) => waiting.push(resolve));
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active -= 1;
    }
  };
}

const withHeldOriginal = createLimiter(MAX_HELD_ORIGINALS);
const withResizeSlot = createLimiter(MAX_CONCURRENT_RESIZES);

/**
 * Where the `w` thumbnail of one version of `path` is kept:
 * `workspaces/w/media/.thumbnails/1700000000-shot.png/<generation>-640.webp`.
 * Under the original's folder, so deleting a workspace's media prefix takes
 * them too; the generation makes a replaced original get a new one.
 */
function storedThumbnailPath(path: string, generation: string, w: ThumbnailWidth): string {
  const slash = path.lastIndexOf('/');
  return `${path.slice(0, slash + 1)}${STORED_THUMBNAIL_DIR}/${path.slice(slash + 1)}/${generation}-${w}.webp`;
}

/** The kept thumbnail, or null when there is none yet (or Storage would not give it). */
async function readStoredThumbnail(storedPath: string): Promise<ThumbnailEntry | null> {
  try {
    const [data] = await getAdminStorage().bucket().file(storedPath).download();
    return data.byteLength > 0 ? { buffer: new Uint8Array(data), timestamp: Date.now() } : null;
  } catch (error) {
    // error-reporting: log-only — a missing copy is the normal first request,
    // and any other failure falls back to making the thumbnail here.
    if ((error as { code?: number }).code !== 404) {
      console.warn('[image-proxy] stored thumbnail unreadable, resizing instead', storedPath, error);
    }
    return null;
  }
}

/**
 * Keeps a made thumbnail in Storage. Awaited, not left running after the
 * response: Cloud Run throttles the CPU of an instance with no request open.
 */
async function storeThumbnail(storedPath: string, entry: ThumbnailEntry): Promise<void> {
  try {
    await getAdminStorage().bucket().file(storedPath).save(Buffer.from(entry.buffer), {
      resumable: false,
      contentType: 'image/webp',
      metadata: { cacheControl: `public, max-age=${THUMBNAIL_MAX_AGE_S}` },
    });
  } catch (error) {
    // error-reporting: log-only — best-effort write; the thumbnail is served
    // anyway and the next cold request makes it again.
    console.warn('[image-proxy] could not keep the thumbnail', storedPath, error);
  }
}

function rememberThumbnail(key: string, entry: ThumbnailEntry) {
  thumbnailCacheBytes += entry.buffer.byteLength;
  thumbnailCache.set(key, entry);
  // Oldest first: a Map iterates in insertion order.
  for (const [oldKey, old] of thumbnailCache) {
    if (thumbnailCacheBytes <= THUMBNAIL_CACHE_BYTES) break;
    thumbnailCache.delete(oldKey);
    thumbnailCacheBytes -= old.buffer.byteLength;
  }
}

function canThumbnail(path: string, stat: StorageObject): boolean {
  return (
    // A kept thumbnail is not thumbnailed again.
    !`/${path}`.includes(`/${STORED_THUMBNAIL_DIR}/`) &&
    stat.contentType.startsWith('image/') &&
    stat.contentType !== 'image/svg+xml' &&
    stat.size > 0 &&
    stat.size <= MAX_THUMBNAIL_SOURCE_BYTES
  );
}

async function makeThumbnail(path: string, w: ThumbnailWidth): Promise<ThumbnailEntry | null> {
  return withHeldOriginal(async () => {
    // A cached original is reused; otherwise it is read for this resize only,
    // so a grid does not push the originals other requests need out of the cache.
    // The read is outside the resize slot: it waits on Storage, not the CPU.
    const cached = fileCache.get(path);
    const source = cached && Date.now() - cached.timestamp < CACHE_TTL_MS
      ? cached.buffer
      : (await getAdminStorage().bucket().file(path).download())[0];
    return withResizeSlot(() => resize(path, source, w));
  });
}

async function resize(path: string, source: Uint8Array, w: ThumbnailWidth): Promise<ThumbnailEntry | null> {
  try {
    const options = { animated: false, limitInputPixels: MAX_THUMBNAIL_SOURCE_PIXELS };
    const meta = await sharp(source, options).metadata();
    if (!meta.width || !meta.height) return null;
    // EXIF orientations 5-8 are a quarter turn: the picture displays the other way round.
    const turned = (meta.orientation ?? 1) >= 5;
    const size = turned ? thumbnailSize(meta.height, meta.width, w) : thumbnailSize(meta.width, meta.height, w);
    const data = await sharp(source, options)
      .rotate()
      .resize(size.width, size.height, { fit: 'fill' })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer();
    return { buffer: new Uint8Array(data), timestamp: Date.now() };
  } catch (error) {
    // error-reporting: log-only — a format sharp cannot read (or a picture
    // over the pixel cap) is served as the original, as before.
    console.warn('[image-proxy] thumbnail failed, serving the original', path, error);
    return null;
  }
}

/** The kept copy when there is one; otherwise made here, and kept for next time. */
async function loadThumbnail(path: string, stat: StorageObject, w: ThumbnailWidth): Promise<ThumbnailEntry | null> {
  const storedPath = stat.generation ? storedThumbnailPath(path, stat.generation, w) : null;
  if (storedPath) {
    const stored = await readStoredThumbnail(storedPath);
    if (stored) return stored;
  }
  const made = await makeThumbnail(path, w);
  if (made && storedPath) await storeThumbnail(storedPath, made);
  return made;
}

/**
 * SVG is never served as SVG (#3641): opened on its own, an SVG is a document
 * that can run script on our origin. Workspace logos may be SVG, so the proxy
 * answers a PNG of it instead, made once and kept in memory with the thumbnails.
 */
const MAX_SVG_SOURCE_BYTES = 2 * 1024 * 1024;
/** The PNG's longer side. A logo is shown at a few hundred pixels at most. */
const SVG_RASTER_SIZE = 512;

async function rasterizeSvg(path: string): Promise<ThumbnailEntry | null> {
  return withHeldOriginal(async () => {
    const [source] = await getAdminStorage().bucket().file(path).download();
    return withResizeSlot(async () => {
      try {
        const options = { limitInputPixels: MAX_THUMBNAIL_SOURCE_PIXELS };
        const meta = await sharp(source, options).metadata();
        if (!meta.width || !meta.height) return null;
        // Rendered at the density that puts its longer side at SVG_RASTER_SIZE,
        // so a 24-pixel icon is drawn sharp rather than scaled up blurry.
        const density = Math.min(2400, Math.max(1, (72 * SVG_RASTER_SIZE) / Math.max(meta.width, meta.height)));
        const data = await sharp(source, { ...options, density })
          .resize(SVG_RASTER_SIZE, SVG_RASTER_SIZE, { fit: 'inside' })
          .png()
          .toBuffer();
        return { buffer: new Uint8Array(data), timestamp: Date.now() };
      } catch (error) {
        // error-reporting: log-only — an SVG sharp cannot draw is refused (415).
        console.warn('[image-proxy] could not draw the SVG', path, error);
        return null;
      }
    });
  });
}

function unsupportedType(): NextResponse {
  return NextResponse.json(
    { error: 'This file type is not served here.' },
    { status: 415, headers: SERVED_MEDIA_HEADERS }
  );
}

/** The `w` thumbnail of `path`, or null when it cannot be made (the caller serves the original). */
function getThumbnail(path: string, stat: StorageObject, w: ThumbnailWidth): Promise<ThumbnailEntry | null> {
  return cachedDerivative(`${path}@${w}`, () => loadThumbnail(path, stat, w));
}

/** The PNG drawing of an SVG object, or null when it cannot be drawn. */
function getSvgRaster(path: string): Promise<ThumbnailEntry | null> {
  return cachedDerivative(`${path}@png`, () => rasterizeSvg(path));
}

/** A picture made from a stored object: from memory when fresh, made once when several ask at a time. */
async function cachedDerivative(
  key: string,
  load: () => Promise<ThumbnailEntry | null>
): Promise<ThumbnailEntry | null> {
  const cached = thumbnailCache.get(key);
  if (cached && Date.now() - cached.timestamp < THUMBNAIL_TTL_MS) return cached;

  const inflight = inflightThumbnails.get(key);
  if (inflight) return inflight;

  const promise = load()
    .then((entry) => {
      if (entry) {
        if (cached) {
          thumbnailCache.delete(key);
          thumbnailCacheBytes -= cached.buffer.byteLength;
        }
        rememberThumbnail(key, entry);
      }
      return entry;
    })
    .finally(() => inflightThumbnails.delete(key));
  inflightThumbnails.set(key, promise);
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
  const limited = limitByIp(request.headers, 'image-proxy', PER_IP, { headers: SERVED_MEDIA_HEADERS });
  if (limited) return limited;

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
    // The Storage emulator under `dev:emu` serves the same /v0/b/…/o/… shape.
    const firebasePathMatch =
      imageUrl.match(/firebasestorage\.googleapis\.com\/v0\/b\/[^/]+\/o\/(.+?)(\?|$)/) ??
      (storageEmulatorOn() && imageUrl.startsWith(`${STORAGE_EMULATOR_ORIGIN}/v0/b/`)
        ? imageUrl.match(/\/v0\/b\/[^/]+\/o\/(.+?)(\?|$)/)
        : null);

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

    // Only the prefixes the app renders (#3641). Answered as missing, with no
    // fallback redirect, so the route says nothing about the rest of the bucket.
    if (!isProxyablePath(path)) {
      return NextResponse.json(
        { error: 'File not found in storage' },
        { status: 404, headers: SERVED_MEDIA_HEADERS }
      );
    }

    try {
      const thumbnailWidth = parseThumbnailWidth(searchParams.get('w'));
      const readyThumbnail = thumbnailWidth ? thumbnailCache.get(`${path}@${thumbnailWidth}`) : undefined;
      if (readyThumbnail && Date.now() - readyThumbnail.timestamp < THUMBNAIL_TTL_MS) {
        return derivativeResponse(readyThumbnail);
      }

      const cached = fileCache.get(path);
      const stat = cached && Date.now() - cached.timestamp < CACHE_TTL_MS
        ? { size: cached.buffer.byteLength, contentType: cached.contentType, generation: cached.generation }
        : await statFile(path);
      if (!stat) {
        throw new Error('FILE_NOT_FOUND');
      }

      // Media only, whatever type the object declares (#3641). An SVG is
      // answered as a PNG of it; anything else that is not media is refused.
      if (bareContentType(stat.contentType) === SVG_TYPE) {
        if (stat.size > MAX_SVG_SOURCE_BYTES) return unsupportedType();
        const raster = await getSvgRaster(path);
        return raster ? derivativeResponse(raster, 'image/png') : unsupportedType();
      }
      const servedType = servedMediaType(stat.contentType);
      if (!servedType) return unsupportedType();

      if (thumbnailWidth && canThumbnail(path, stat)) {
        const thumbnail = await getThumbnail(path, stat, thumbnailWidth);
        if (thumbnail) return derivativeResponse(thumbnail);
      }

      if (stat.size > MAX_BUFFERED_BYTES) {
        const signed = await signedReadUrl(path);
        if (signed) {
          return NextResponse.redirect(signed, {
            status: 302,
            headers: { 'Cache-Control': `private, max-age=${SIGNED_REDIRECT_MAX_AGE_S}` },
          });
        }
        return streamFile(path, stat, servedType, request.headers.get('range'));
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
        ...SERVED_MEDIA_HEADERS,
        'Content-Type': servedType,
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
 * A thumbnail or an SVG's drawing, whole. Every stored object name carries its
 * upload time, so the bytes behind one `url` + `w` never change and the browser
 * may keep them for a week.
 */
function derivativeResponse(entry: ThumbnailEntry, contentType: 'image/webp' | 'image/png' = 'image/webp'): NextResponse {
  return new NextResponse(entry.buffer as unknown as BodyInit, {
    status: 200,
    headers: {
      ...SERVED_MEDIA_HEADERS,
      'Content-Type': contentType,
      'Content-Length': String(entry.buffer.byteLength),
      'Cache-Control': `public, max-age=${THUMBNAIL_MAX_AGE_S}, s-maxage=${THUMBNAIL_MAX_AGE_S}`,
      'Access-Control-Allow-Origin': '*',
    },
  });
}

/**
 * Serve a large object straight from Storage, one capped range at a time.
 * Nothing is buffered: the Storage read stream is piped into the response.
 */
function streamFile(path: string, stat: StorageObject, servedType: string, rangeHeader: string | null): NextResponse {
  const headers: Record<string, string> = {
    ...SERVED_MEDIA_HEADERS,
    'Content-Type': servedType,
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
