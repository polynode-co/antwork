import { getAdminStorage } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import {
  MEDIA_DELETED_MESSAGE,
  MEDIA_NOT_IN_LIBRARY_MESSAGE,
  PreflightRejectionError,
} from '../common/error-parser';
import {
  extractFirebaseStorageUrl,
  findMediaMixProblemForUrls,
  isPathMediaType,
  mediaMixMessage,
  resolveMediaContentType,
} from '../common/media-specs';
import { assertTextValidForPlatform } from '../common/text-validations';
import { instanceUrlFor, mastodon, mastodonRequest, tokenFor } from './api';

/**
 * Publish one post to Mastodon: upload the media (`POST /api/v2/media`, which
 * may process asynchronously), then `POST /api/v1/statuses`.
 *
 * Mastodon takes up to four images or one video, never both. The text limit
 * is the server's own, read at connect (`account.maxCharacters`).
 */

export const MASTODON_MAX_IMAGES = 4;
const MEDIA_POLL_INTERVAL_MS = 2_000;
const MEDIA_POLL_TIMEOUT_MS = 180_000;

export interface LoadedMedia {
  kind: 'image' | 'video';
  buffer: Buffer;
  contentType: string;
  name: string;
}

interface MediaAttachment {
  id: string;
  type?: string;
  url?: string | null;
}

interface Status {
  id: string;
  url?: string | null;
  uri?: string;
}

/** Read the post's media out of the workspace's storage. */
async function loadMedia(mediaUrls: string[]): Promise<LoadedMedia[]> {
  const bucket = getAdminStorage().bucket();
  const loaded: LoadedMedia[] = [];
  for (const mediaUrl of mediaUrls) {
    const storageUrl = extractFirebaseStorageUrl(mediaUrl);
    const pathMatch = storageUrl?.match(/\/o\/(.+?)\?/);
    if (!pathMatch?.[1]) throw new PreflightRejectionError(MEDIA_NOT_IN_LIBRARY_MESSAGE);
    const path = decodeURIComponent(pathMatch[1]);
    const isVideo = isPathMediaType(path, 'video');
    const isImage = isPathMediaType(path, 'image');
    const name = path.split('/').pop() || 'media';
    if (!isVideo && !isImage) {
      throw new PreflightRejectionError(`Mastodon takes images (JPEG, PNG, WebP) or one video (MP4, MOV), not this file: ${name}.`);
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const [buffer] = await file.download();
    const [metadata] = await file.getMetadata();
    loaded.push({
      kind: isVideo ? 'video' : 'image',
      buffer,
      contentType: resolveMediaContentType(metadata.contentType, path.split('.').pop(), isVideo),
      name,
    });
  }
  return loaded;
}

/**
 * Upload one file. `POST /api/v2/media` answers 200 with a `url` when the file
 * is ready, or 202 with `url: null` while the server is still processing it
 * (video always, large images sometimes); then `GET /api/v1/media/:id` is
 * polled, which answers 206 until it is done. A status may not reference an
 * attachment that is still processing.
 */
export async function uploadMedia(
  origin: string,
  token: string,
  media: LoadedMedia,
  { pollIntervalMs = MEDIA_POLL_INTERVAL_MS, timeoutMs = MEDIA_POLL_TIMEOUT_MS } = {},
): Promise<string> {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(media.buffer)], { type: media.contentType }), media.name);
  const uploaded = await mastodonRequest<MediaAttachment>(origin, '/api/v2/media', {
    method: 'POST',
    token,
    body: form,
    timeoutMs: 300_000,
  });

  let attachment = uploaded.data;
  let ready = uploaded.status === 200 && !!attachment.url;
  const deadline = Date.now() + timeoutMs;
  while (!ready) {
    if (Date.now() > deadline) throw new Error('Mastodon media processing timed out (504)');
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    const polled = await mastodonRequest<MediaAttachment>(origin, `/api/v1/media/${encodeURIComponent(attachment.id)}`, {
      token,
    });
    attachment = polled.data;
    ready = polled.status === 200 && !!attachment.url;
  }
  return attachment.id;
}

/** The body of `POST /api/v1/statuses`. Pure, so its shape is tested without any network. */
export function buildStatusBody(input: { text: string; mediaIds: string[] }): Record<string, unknown> {
  return {
    status: input.text,
    visibility: 'public',
    ...(input.mediaIds.length ? { media_ids: input.mediaIds } : {}),
  };
}

export async function publishToMastodon(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const text = post.content?.text?.trim() || '';
  assertTextValidForPlatform('mastodon', text, account.maxCharacters);

  const mediaUrls = post.content?.mediaUrls ?? [];
  const mix = findMediaMixProblemForUrls('mastodon', mediaUrls);
  if (mix) throw new PreflightRejectionError(mediaMixMessage('mastodon', mix));

  const media = await loadMedia(mediaUrls);
  const images = media.filter((m) => m.kind === 'image');
  const videos = media.filter((m) => m.kind === 'video');
  if (images.length > MASTODON_MAX_IMAGES) {
    throw new PreflightRejectionError(
      `Mastodon posts take up to ${MASTODON_MAX_IMAGES} images, and this one has ${images.length}. Remove ${images.length - MASTODON_MAX_IMAGES}.`,
    );
  }
  if (videos.length > 1) {
    throw new PreflightRejectionError(`Mastodon posts take one video, and this one has ${videos.length}.`);
  }

  const origin = instanceUrlFor(account);
  const token = tokenFor(account);

  const mediaIds: string[] = [];
  for (const item of media) mediaIds.push(await uploadMedia(origin, token, item));

  const status = await mastodon<Status>(origin, '/api/v1/statuses', {
    token,
    json: buildStatusBody({ text, mediaIds }),
    // A Cloud Tasks retry of the same post inside the hour gets the status the
    // first attempt made instead of a duplicate (Mastodon keeps the key 1h).
    // Never without an id: a shared `antwork-undefined` made Mastodon return
    // the first post for every later one (live test, 2026-10-24).
    headers: post.id ? { 'Idempotency-Key': `antwork-${post.id}` } : undefined,
  });

  return {
    postId: status.id,
    publishedUrl: status.url || status.uri || undefined,
  };
}
