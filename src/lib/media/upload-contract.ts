/**
 * The rules both upload routes have to agree on.
 *
 * `/api/media/upload-url` mints a signed URL for a direct-to-GCS PUT;
 * `/api/media/upload` takes the bytes itself when this server cannot sign. They
 * must apply the same content-type allow-list, the same size ceilings and the
 * same object naming, or the fallback becomes a way around the limits the
 * signed path enforces.
 */

export type UploadKind = 'media' | 'logo';

// Keep in step with the limits storage.rules used to enforce client-side.
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_MEDIA_BYTES = 1024 * 1024 * 1024; // 1 GB

/**
 * The ceiling on the fallback path specifically.
 *
 * Those bytes are buffered in the server's memory instead of streaming past it,
 * and Cloud Run caps request bodies at 32 MB — which is exactly why the signed
 * path exists. The fallback is a local convenience, not a second way to move a
 * gigabyte.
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

export function maxBytesFor(kind: UploadKind): number {
  return kind === 'logo' ? MAX_IMAGE_BYTES : MAX_MEDIA_BYTES;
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

export function storageObjectPath(
  workspaceId: string,
  kind: UploadKind,
  fileName: string
): string {
  return `workspaces/${workspaceId}/${kind}/${Date.now()}-${sanitizeFileName(fileName)}`;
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
