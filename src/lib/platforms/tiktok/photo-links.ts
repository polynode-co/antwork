/**
 * The links TikTok downloads a photo post's images from.
 *
 * TikTok takes photos only by `PULL_FROM_URL`: there is no upload, and each URL
 * must sit on a domain verified for the TikTok app, over https, and answer
 * without a redirect.
 * https://developers.tiktok.com/doc/content-posting-api-media-transfer-guide
 *
 * A storage URL is on Google's domain, so the publisher writes each image as a
 * JPEG under `PHOTO_COPY_PREFIX` and hands TikTok a link on this app's own
 * domain (`APP_URL`), served by `GET /api/media/tiktok-photo/[token]`.
 *
 * Not an open door to the bucket: the token is signed and expires, only the
 * publisher signs one, and the route reads nothing outside `PHOTO_COPY_PREFIX`.
 * The copies are temporary: the bucket deletes `temp/processed/` after a day.
 */

import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

/** Where the publisher writes the JPEG copies TikTok downloads. */
export const PHOTO_COPY_PREFIX = 'temp/processed/tiktok/';

/** TikTok gives up on a download one hour after it starts; this leaves room for a slow start. */
export const PHOTO_LINK_TTL_SECONDS = 3 * 60 * 60;

/** Derived from the secret the app already signs with, under its own label. */
function photoKey(): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  return createHash('sha256').update(`tiktok-photo:${secret}`).digest();
}

function isPhotoCopy(path: unknown): path is string {
  return (
    typeof path === 'string' &&
    path.startsWith(PHOTO_COPY_PREFIX) &&
    path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  );
}

/** The link TikTok downloads the copy at `path` from. Throws without a signing secret or for any other path. */
export function tiktokPhotoLink(path: string, now: number = Date.now()): string {
  const key = photoKey();
  if (!key) throw new Error('TikTok photo links need MCP_CONNECT_SECRET to be set');
  if (!isPhotoCopy(path)) throw new Error('Not a TikTok photo copy');
  const payload = Buffer.from(
    JSON.stringify({ p: path, e: Math.floor(now / 1000) + PHOTO_LINK_TTL_SECONDS }),
  ).toString('base64url');
  const sig = createHmac('sha256', key).update(payload).digest('base64url');
  const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
  return `${base}/api/media/tiktok-photo/${payload}.${sig}.jpg`;
}

/** The storage path a link's token names, or null for one we did not sign or that has expired. */
export function verifyTikTokPhotoToken(token: string, now: number = Date.now()): string | null {
  const key = photoKey();
  const parts = token.replace(/\.jpg$/, '').split('.');
  if (!key || parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = createHmac('sha256', key).update(payload).digest();
  const provided = Buffer.from(sig, 'base64url');
  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) return null;
  let claims: { p?: unknown; e?: unknown } | null;
  try {
    claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    // error-reporting: log-only — an unparseable payload is a refused link.
    return null;
  }
  if (!claims || typeof claims.e !== 'number' || claims.e < now / 1000) return null;
  return isPhotoCopy(claims.p) ? claims.p : null;
}
