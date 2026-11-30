/**
 * What the image proxies (`/api/image/proxy`, `/api/image/proxy-external`) may
 * answer with on the app's own origin (#3641).
 *
 * Both proxies hand back bytes someone else chose: an upstream page, or an
 * object in our bucket. Served with the upstream's own content type, an HTML
 * page or an SVG would run as a document on our origin. So they answer only
 * media that cannot script (raster images, video, PDF), and every answer
 * carries a sandboxing CSP in case a browser ever renders one as a document.
 */

/** Headers on every proxy answer. `sandbox` gives a rendered document an opaque origin and no scripts. */
export const SERVED_MEDIA_HEADERS: Readonly<Record<string, string>> = {
  'Content-Security-Policy': "sandbox; default-src 'none'",
  'Content-Disposition': 'inline',
  'X-Content-Type-Options': 'nosniff',
};

export const SVG_TYPE = 'image/svg+xml';

/** The bare, lower-case media type: `Image/PNG; charset=x` is `image/png`. */
export function bareContentType(raw: string | null | undefined): string {
  return (raw ?? '').split(';')[0].trim().toLowerCase();
}

/**
 * The content type a proxy may serve, or null when it must refuse: raster
 * images (never SVG, which can carry script), video and PDF.
 */
export function servedMediaType(raw: string | null | undefined): string | null {
  const type = bareContentType(raw);
  if (!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/.test(type)) return null;
  if (type === SVG_TYPE) return null;
  if (type.startsWith('image/') || type.startsWith('video/') || type === 'application/pdf') return type;
  return null;
}

/** A header that says nothing about the bytes, so the bytes are looked at instead. */
export function isUntypedContentType(raw: string | null | undefined): boolean {
  const type = bareContentType(raw);
  return type === '' || type === 'application/octet-stream' || type === 'binary/octet-stream';
}

/** JPEG, PNG, GIF or WebP by its first bytes, or null. */
export function sniffRasterImage(bytes: Uint8Array): string | null {
  const at = (i: number) => bytes[i];
  const ascii = (start: number, text: string) =>
    bytes.length >= start + text.length && [...text].every((c, i) => at(start + i) === c.charCodeAt(0));
  if (bytes.length >= 3 && at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && at(0) === 0x89 && ascii(1, 'PNG\r\n\x1a\n')) return 'image/png';
  if (ascii(0, 'GIF87a') || ascii(0, 'GIF89a')) return 'image/gif';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  return null;
}

/**
 * Bucket prefixes `/api/image/proxy` reads. Everything the app shows lives
 * under them; anything else in the bucket (backups, publish-time copies,
 * unused prefixes) is not the proxy's to serve.
 *
 * - `workspaces/`: workspace media, logos and their kept thumbnails.
 * - `social-profiles/`: account pictures cached at connect.
 * - `landing/`: the marketing site's videos and images.
 * - `posts/`: media of posts drafted before 2026-03-18, when compose still
 *   uploaded per user. Clients can no longer write there (storage.rules), so
 *   it only holds what those posts reference.
 */
export const PROXYABLE_PREFIXES = ['workspaces/', 'social-profiles/', 'landing/', 'posts/'] as const;

export function isProxyablePath(path: string): boolean {
  if (!PROXYABLE_PREFIXES.some((prefix) => path.startsWith(prefix))) return false;
  // An object name is literal in Storage, but a dot segment or an empty one
  // has no business in a path the app produced.
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}
