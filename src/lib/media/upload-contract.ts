/**
 * The rules both upload routes have to agree on.
 *
 * `/api/media/upload-url` mints a signed URL for a direct-to-GCS PUT;
 * `/api/media/upload` takes the bytes itself when this server cannot sign. They
 * must apply the same content-type allow-list, the same size ceilings and the
 * same object naming, or the fallback becomes a way around the limits the
 * signed path enforces.
 */

import { randomBytes } from 'crypto';

import { uploadCapForFile } from '@/lib/media/upload-limits';

export type UploadKind = 'media' | 'logo';

/**
 * The workspace logo ceiling, and nothing else.
 *
 * It was called `MAX_IMAGE_BYTES` and reads as the cap on an uploaded image,
 * which is what `MAX_IMAGE_UPLOAD_BYTES` in `upload-limits.ts` actually is.
 * Both are 10 MB and neither is derived from the other, so the collision was
 * two names for one number that happen to agree today and are free to drift —
 * `/docs/limits` publishes the other one. `maxBytesFor` only ever returns this
 * for `kind === 'logo'`; the name now says so.
 */
export const MAX_LOGO_BYTES = 10 * 1024 * 1024; // 10 MB

/**
 * The proxy path's own ceiling, and the reason it is separate.
 *
 * Those bytes are buffered in the server's memory instead of streaming past
 * it, and Cloud Run caps request bodies at 32 MB — which is exactly why the
 * signed path exists. The fallback is a local convenience, not a second way to
 * move a gigabyte.
 */

export const MAX_PROXY_UPLOAD_BYTES = 32 * 1024 * 1024; // 32 MB

export function isAllowedContentType(kind: UploadKind, contentType: string): boolean {
  if (kind === 'logo') return contentType.startsWith('image/');
  return (
    contentType.startsWith('image/') ||
    contentType.startsWith('video/') ||
    contentType === 'application/pdf'
  );
}

/**
 * The cap for one upload, by kind and by what the file claims to be.
 *
 * Media used to be a flat 1 GB here while `upload-limits.ts` said 100 MB for
 * video and PDF and 10 MB for an image, `/docs/limits` published those figures,
 * the media page enforced them in the browser and `upload_size_cap_for_mime` in
 * agent-service refused above them. A file between the two was refused
 * everywhere except a direct PUT to the signed URL this route mints — and
 * nothing re-checks those bytes, because they go straight to GCS.
 *
 * So the ceiling is `uploadCapForFile` now: one definition, shared with the
 * browser, matching `_MAX_BYTES_IMAGE` / `_MAX_BYTES_VIDEO_PDF` in the Python.
 * `name` is unused by that helper — the content type is what decides — so the
 * empty string is not a shortcut, it is the whole input this route has.
 */
export function maxBytesFor(kind: UploadKind, contentType: string): number {
  if (kind === 'logo') return MAX_LOGO_BYTES;
  return uploadCapForFile({ type: contentType, name: '' });
}

/**
 * Strip anything that could let a caller escape its workspace prefix or smuggle
 * a path separator into the object name. Firebase renders these names in the
 * media library, so keep them recognizable rather than hashing them outright.
 */
export function sanitizeFileName(name: string): string {
  const base = name.split('/').pop()?.split('\\').pop() ?? 'file';
  const cleaned = base.replace(/[^A-Za-z0-9._ -]/g, '_').replace(/^\.+/, '');
  return cleaned.slice(0, 120) || 'file';
}

/**
 * Where an upload is stored. Storage rules let anyone fetch an object by its
 * exact path (the media URL carries no token), so the name must not be
 * guessable from the workspace id, a time and a file name: 16 random bytes sit
 * between the time and the name, as `storeBytes` in ingest-url.ts adds its own.
 */
export function storageObjectPath(
  workspaceId: string,
  kind: UploadKind,
  fileName: string
): string {
  const nonce = randomBytes(16).toString('hex');
  return `workspaces/${workspaceId}/${kind}/${Date.now()}-${nonce}-${sanitizeFileName(fileName)}`;
}

/**
 * Objects under `workspaces/**` are world-readable by storage.rules, so the
 * tokenless media URL resolves without a download token.
 */
export function publicMediaUrl(bucketName: string, path: string): string {
  return (
    `https://firebasestorage.googleapis.com/v0/b/${bucketName}/o/` +
    `${encodeURIComponent(path)}?alt=media`
  );
}
