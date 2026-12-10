/**
 * Preview images of published posts that an AI can open, served by the agent
 * at `api.antwork.io/previews/<token>.jpg` (`agent-service/app/previews/`).
 *
 * An AI checking that a new photo or video is not one the account already
 * posted needs to look at what it posted. The networks' own files are on
 * their CDNs and expire, YouTube and TikTok hand out no file at all, and an
 * AI in a sandbox may reach only `api.antwork.io`. So each post read back
 * (`fetchPlatformPosts`) or read from Antwork (`get_post`, `GET /api/v1/posts/{id}`)
 * carries `previewUrl`, a link to a small JPEG the agent makes from:
 *
 * - the network's preview image of the post (a video's cover or thumbnail,
 *   else its first image), on one of `PREVIEW_HOSTS`;
 * - or the post's first library file, under `workspaces/<id>/media/`.
 *
 * Not an open proxy. The link is a signed, expiring token naming the
 * workspace and the one source it may read: only this server signs one, and
 * only after reading that workspace's post. The agent checks the signature,
 * the expiry, the host (`PREVIEW_HOSTS`) or that a library file is under the
 * token's own workspace, then reads at most `PREVIEW_MAX_SOURCE_BYTES` of an
 * image (or one frame of a library video) and answers a JPEG.
 *
 * Token: `<payload b64url>.<sig b64url>`, payload compact JSON
 * `{"w": workspaceId, "s": sourceUrl, "e": unixSeconds}`, signature
 * HMAC-SHA256 over the payload's base64url with `previewKey()`.
 * `test/fixtures/media-preview-contract.json` pins it from both sides
 * (`media-preview-url.test.ts`, `agent-service/tests/test_previews.py`).
 *
 * Mastodon is left out: each instance serves its own media from its own host,
 * so there is no host list to hold it to. X gives none because its preview
 * would be an extra billed read; LinkedIn's read gives asset ids, not files.
 */

import { createHash, createHmac } from 'crypto';
import { agentPublicUrl } from './upload-ticket';
import { storageObjectPathFromDownloadUrl } from './storage-origin';

/** How long a preview link opens. A network's own file behind it can expire sooner. */
export const PREVIEW_TTL_SECONDS = 24 * 60 * 60;

/**
 * The hosts (and their subdomains) a network's preview image may come from.
 * `PREVIEW_HOSTS` in `agent-service/app/previews/tokens.py` is the same list.
 */
export const PREVIEW_HOSTS: readonly string[] = [
  'cdninstagram.com', // Instagram, Threads
  'fbcdn.net', // Facebook, Instagram, Threads
  'ytimg.com', // YouTube
  'tiktokcdn.com', // TikTok
  'tiktokcdn-us.com',
  'tiktokcdn-eu.com',
  'pinimg.com', // Pinterest
  'cdn.bsky.app', // Bluesky images
  'video.bsky.app', // Bluesky video thumbnails
];

/** The signing key: derived from the secret the agent and the app share, under its own label. */
function previewKey(): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  return createHash('sha256').update(`media-preview:${secret}`).digest();
}

function parse(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    // error-reporting: log-only — a string that will not parse has no preview.
    return null;
  }
}

/** Whether `raw` is an https URL on one of `PREVIEW_HOSTS`. */
export function isPreviewHost(raw: string): boolean {
  const url = parse(raw);
  if (!url || url.protocol !== 'https:' || url.port !== '' || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  return PREVIEW_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}

/** Whether `raw` is a library file of `workspaceId`: a Storage download URL under its `media/`. */
export function isWorkspaceLibraryFile(raw: string, workspaceId: string): boolean {
  if (!workspaceId) return false;
  const path = storageObjectPathFromDownloadUrl(raw);
  if (!path || !path.startsWith(`workspaces/${workspaceId}/media/`)) return false;
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** The token for `source` in `workspaceId`, expiring `ttlSeconds` after `now`. Null without the secret. */
export function signPreviewToken(workspaceId: string, source: string, now: number = Date.now(), ttlSeconds = PREVIEW_TTL_SECONDS): string | null {
  const key = previewKey();
  if (!key) return null;
  const payload = Buffer.from(JSON.stringify({ w: workspaceId, s: source, e: Math.floor(now / 1000) + ttlSeconds })).toString('base64url');
  const sig = createHmac('sha256', key).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/**
 * The preview link of `source` for a post of `workspaceId`, or undefined when
 * there is none to give: no source, a source on no expected host and not this
 * workspace's library file, or no signing secret.
 */
export function previewUrlFor(workspaceId: string, source: string | null | undefined, now: number = Date.now()): string | undefined {
  if (!workspaceId || typeof source !== 'string' || !source) return undefined;
  if (!isPreviewHost(source) && !isWorkspaceLibraryFile(source, workspaceId)) return undefined;
  const token = signPreviewToken(workspaceId, source, now);
  return token ? `${agentPublicUrl()}/previews/${token}.jpg` : undefined;
}
