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
import { checkDurationSeconds } from '../common/video-duration-check';
import { readStoredVideoDurationSeconds, storageRangeBody, type StoredFile } from '../common/storage-stream';
import {
  BLUESKY_VIDEO_SERVICE,
  BlueskyApiError,
  resolveHandle,
  xrpc,
} from './api';
import { encodePostId, postWebUrl, type StrongRef } from './post-uri';
import { buildFacets, firstLink, type Facet } from './facets';
import { fetchLinkCard, type LinkCardData } from './link-card';
import { BLUESKY_IMAGE_MAX_BYTES, prepareImageForBluesky } from './media';
import { pdsUrlFor, withBlueskySession } from './token';

/**
 * Publish one post to Bluesky: `com.atproto.repo.createRecord` with an
 * `app.bsky.feed.post` record.
 *
 * What goes in the record, and where each piece comes from:
 *   text      the post copy, at most 300 graphemes (checked before anything
 *             is uploaded)
 *   facets    links, mentions and tags, in UTF-8 byte offsets (`facets.ts`)
 *   embed     ONE of: up to four images, one video, or a link card. Bluesky
 *             has no post that mixes images and video, so that is refused.
 */

export const BLUESKY_MAX_IMAGES = 4;
export { BLUESKY_VIDEO_MAX_BYTES } from '../common/media-file-rules';
import { BLUESKY_VIDEO_MAX_BYTES } from '../common/media-file-rules';
const VIDEO_POLL_INTERVAL_MS = 2_000;
const VIDEO_POLL_TIMEOUT_MS = 180_000;

interface BlobRef {
  $type: 'blob';
  ref: { $link: string };
  mimeType: string;
  size: number;
}

type AspectRatio = { width: number; height: number };

export type BlueskyEmbed =
  | { $type: 'app.bsky.embed.images'; images: Array<{ alt: string; image: BlobRef; aspectRatio?: AspectRatio }> }
  | { $type: 'app.bsky.embed.video'; video: BlobRef; alt?: string; aspectRatio?: AspectRatio }
  | {
      $type: 'app.bsky.embed.external';
      external: { uri: string; title: string; description: string; thumb?: BlobRef };
    };

export interface BlueskyPostRecord {
  $type: 'app.bsky.feed.post';
  text: string;
  createdAt: string;
  langs?: string[];
  facets?: Facet[];
  embed?: BlueskyEmbed;
}

/** The record itself. Pure, so its shape is tested without any network. */
export function buildPostRecord(input: {
  text: string;
  createdAt: Date;
  facets?: Facet[];
  embed?: BlueskyEmbed;
  langs?: string[];
}): BlueskyPostRecord {
  return {
    $type: 'app.bsky.feed.post',
    text: input.text,
    createdAt: input.createdAt.toISOString(),
    ...(input.langs?.length ? { langs: input.langs } : {}),
    ...(input.facets?.length ? { facets: input.facets } : {}),
    ...(input.embed ? { embed: input.embed } : {}),
  };
}

/**
 * An image is held in memory (it is re-encoded to fit); a video stays in
 * storage and is streamed into the upload, never held whole (#2929; a
 * 100 MiB video held twice OOM-killed the app, #2927).
 */
type LoadedMedia =
  | { kind: 'image'; buffer: Buffer; contentType: string; path: string }
  | { kind: 'video'; file: StoredFile; size: number; contentType: string; path: string };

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
    if (!isVideo && !isImage) {
      throw new PreflightRejectionError(`Bluesky takes images (JPEG, PNG, WebP) or one MP4 video, not this file: ${path.split('/').pop()}.`);
    }
    const file = bucket.file(path);
    const [exists] = await file.exists();
    if (!exists) throw new PreflightRejectionError(MEDIA_DELETED_MESSAGE);
    const [metadata] = await file.getMetadata();
    const contentType = resolveMediaContentType(metadata.contentType, path.split('.').pop(), isVideo);
    if (isVideo) {
      loaded.push({ kind: 'video', file, size: Number(metadata.size) || 0, contentType, path });
    } else {
      const [buffer] = await file.download();
      loaded.push({ kind: 'image', buffer, contentType, path });
    }
  }
  return loaded;
}

async function uploadBlob(pdsUrl: string, token: string, buffer: Buffer, mimeType: string): Promise<BlobRef> {
  const res = await xrpc<{ blob: BlobRef }>(pdsUrl, 'com.atproto.repo.uploadBlob', {
    token,
    body: buffer,
    contentType: mimeType,
    timeoutMs: 60_000,
  });
  return res.blob;
}

async function uploadImages(pdsUrl: string, token: string, images: Array<Extract<LoadedMedia, { kind: 'image' }>>): Promise<BlueskyEmbed> {
  const out: Array<{ alt: string; image: BlobRef; aspectRatio?: AspectRatio }> = [];
  for (const image of images) {
    const prepared = await prepareImageForBluesky(image.buffer, image.contentType);
    if (!prepared) {
      throw new PreflightRejectionError(
        `Bluesky takes images up to ${BLUESKY_IMAGE_MAX_BYTES / 1_000_000} MB and this one could not be made that small. Use a smaller image.`,
      );
    }
    const blob = await uploadBlob(pdsUrl, token, prepared.buffer, prepared.mimeType);
    out.push({ alt: '', image: blob, ...(prepared.aspectRatio ? { aspectRatio: prepared.aspectRatio } : {}) });
  }
  return { $type: 'app.bsky.embed.images', images: out };
}

interface VideoJobStatus {
  jobId?: string;
  state?: string;
  blob?: BlobRef;
  error?: string;
  message?: string;
}

/**
 * Upload a video through Bluesky's video service, which transcodes it and
 * returns the blob to embed.
 *
 * The service needs a token from the user's PDS proving we may write a blob to
 * their repo: `getServiceAuth` with the PDS's own did:web as audience and
 * `uploadBlob` as the one method it allows. Then the bytes go up, and the job
 * is polled until it has a blob.
 */
async function uploadVideo(account: SocialAccount, pdsUrl: string, token: string, video: Extract<LoadedMedia, { kind: 'video' }>): Promise<BlueskyEmbed> {
  const aud = `did:web:${new URL(pdsUrl).hostname}`;
  const { token: serviceToken } = await xrpc<{ token: string }>(pdsUrl, 'com.atproto.server.getServiceAuth', {
    token,
    params: {
      aud,
      lxm: 'com.atproto.repo.uploadBlob',
      exp: String(Math.floor(Date.now() / 1000) + 30 * 60),
    },
  });

  let status: VideoJobStatus;
  try {
    const res = await xrpc<{ jobStatus?: VideoJobStatus } & VideoJobStatus>(BLUESKY_VIDEO_SERVICE, 'app.bsky.video.uploadVideo', {
      token: serviceToken,
      params: { did: account.accountId, name: `${Date.now()}.mp4` },
      stream: { body: storageRangeBody(video.file, 0, video.size - 1), size: video.size },
      contentType: 'video/mp4',
      timeoutMs: 300_000,
    });
    status = res.jobStatus ?? res;
  } catch (error) {
    // error-reporting: log-only — a 409 is the video service saying it already
    // has this video, which is as good as a new job; anything else rethrows to
    // the publish route, which classifies every publish failure
    const body = (error as BlueskyApiError).body as ({ jobStatus?: VideoJobStatus } & VideoJobStatus) | undefined;
    const apiStatus = (error as BlueskyApiError).status;
    if (apiStatus === 409 && (body?.jobStatus?.jobId || body?.jobId)) {
      status = body.jobStatus ?? body;
    } else if (body?.jobStatus?.error === 'unconfirmed_email' || body?.error === 'unconfirmed_email') {
      // Bluesky only takes video from accounts with a confirmed email
      // (2026-10-22, first real test). It answers 401, which must not read as
      // a dead session: the PDS just issued the service token above.
      throw new PreflightRejectionError(
        'Bluesky only lets accounts with a confirmed email post videos. Confirm your email in Bluesky (Settings, then Account), then publish again.',
      );
    } else if (apiStatus === 401 || apiStatus === 403) {
      // Same reason: the session is fine, so this is the video service's own
      // refusal. Rethrown without the status, which the error parser would
      // read as "reconnect" and mark the account broken.
      throw new Error(`Bluesky's video service refused the upload: ${body?.jobStatus?.error || body?.error || (error as Error).message}`);
    } else {
      throw error;
    }
  }

  const deadline = Date.now() + VIDEO_POLL_TIMEOUT_MS;
  while (!status.blob) {
    if (status.state === 'JOB_STATE_FAILED') {
      throw new PreflightRejectionError(`Bluesky could not process this video: ${status.message || status.error || 'unknown reason'}.`);
    }
    if (!status.jobId) throw new Error('Bluesky video upload returned no job id (502)');
    if (Date.now() > deadline) throw new Error('Bluesky video processing timed out (504)');
    await new Promise((resolve) => setTimeout(resolve, VIDEO_POLL_INTERVAL_MS));
    const polled = await xrpc<{ jobStatus: VideoJobStatus }>(BLUESKY_VIDEO_SERVICE, 'app.bsky.video.getJobStatus', {
      token: serviceToken,
      params: { jobId: status.jobId },
    });
    status = { jobId: status.jobId, ...polled.jobStatus };
  }

  return { $type: 'app.bsky.embed.video', video: status.blob };
}

async function linkCardEmbed(pdsUrl: string, token: string, card: LinkCardData): Promise<BlueskyEmbed> {
  let thumb: BlobRef | undefined;
  if (card.image) {
    try {
      thumb = await uploadBlob(pdsUrl, token, card.image.buffer, card.image.mimeType);
    } catch (error) {
      // error-reporting: log-only — a card without a thumbnail is still a card
      console.warn('[bluesky] link card thumbnail upload failed:', error instanceof Error ? error.message : error);
    }
  }
  return {
    $type: 'app.bsky.embed.external',
    external: { uri: card.uri, title: card.title, description: card.description, ...(thumb ? { thumb } : {}) },
  };
}

export async function publishToBluesky(
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  const text = post.content?.text?.trim() || '';
  assertTextValidForPlatform('bluesky', text);

  const mediaUrls = post.content?.mediaUrls ?? [];
  const mix = findMediaMixProblemForUrls('bluesky', mediaUrls);
  if (mix) throw new PreflightRejectionError(mediaMixMessage('bluesky', mix));

  const media = await loadMedia(mediaUrls);
  const images = media.filter((m): m is Extract<LoadedMedia, { kind: 'image' }> => m.kind === 'image');
  const videos = media.filter((m): m is Extract<LoadedMedia, { kind: 'video' }> => m.kind === 'video');
  if (images.length > BLUESKY_MAX_IMAGES) {
    throw new PreflightRejectionError(`Bluesky posts take up to ${BLUESKY_MAX_IMAGES} images, and this one has ${images.length}. Remove ${images.length - BLUESKY_MAX_IMAGES}.`);
  }
  const video = videos[0];
  if (video) {
    if (video.size > BLUESKY_VIDEO_MAX_BYTES) {
      throw new PreflightRejectionError('Bluesky takes videos up to 100 MB. Use a shorter or smaller video.');
    }
    if (video.size <= 0) throw new PreflightRejectionError('This video is empty. Attach it again.');
    const tooLong = checkDurationSeconds(
      'bluesky',
      await readStoredVideoDurationSeconds(video.file, video.size),
      { displayName: 'Bluesky' },
    );
    if (tooLong) throw new PreflightRejectionError(tooLong);
  }

  const facets = await buildFacets(text, resolveHandle);
  // Only for a post with nothing else to show: a card would replace the media.
  const link = media.length === 0 ? firstLink(text) : null;
  const card = link ? await fetchLinkCard(link) : null;
  const pdsUrl = pdsUrlFor(account);

  const ref = await withBlueskySession(account, async (token) => {
    let embed: BlueskyEmbed | undefined;
    if (video) embed = await uploadVideo(account, pdsUrl, token, video);
    else if (images.length) embed = await uploadImages(pdsUrl, token, images);
    else if (card) embed = await linkCardEmbed(pdsUrl, token, card);

    const record = buildPostRecord({ text, createdAt: new Date(), facets, embed });
    return xrpc<StrongRef>(pdsUrl, 'com.atproto.repo.createRecord', {
      token,
      json: { repo: account.accountId, collection: 'app.bsky.feed.post', record },
    });
  });

  return {
    postId: encodePostId(ref),
    publishedUrl: postWebUrl(account.accountHandle, ref.uri) ?? undefined,
  };
}
