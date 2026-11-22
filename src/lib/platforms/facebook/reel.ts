import type { SocialAccount } from '@/types/database';
import { ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';
import { PreflightRejectionError } from '../common/error-parser';
import { readStoredVideoDurationSeconds, storageRangeBody, streamedInit, type StoredFile } from '../common/storage-stream';
import { reelDurationProblem } from './reel-rules';

/**
 * Facebook Reels, through Meta's Reels Publishing API (#3217).
 *
 * https://developers.facebook.com/docs/video-api/guides/reels-publishing (checked 2026-11-22):
 *   - `POST /{page-id}/video_reels {upload_phase: start}` returns `video_id`
 *     and `upload_url` on rupload.facebook.com; the bytes go there (`offset`
 *     + `file_size` headers), as a video story's do (`story.ts`).
 *   - `POST /{page-id}/video_reels {video_id, upload_phase: finish,
 *     video_state: PUBLISHED, description}` publishes it.
 *   - Same permissions as a feed post: pages_show_list, pages_read_engagement,
 *     pages_manage_posts.
 *   - The cover is `POST /{video-id}/thumbnails {source, is_preferred}`. Its
 *     reference lists the comment permissions, which a Page may not have
 *     granted, so the cover is best-effort: refused, the reel keeps Meta's frame.
 *
 * Scheduling stays ours: the post's Cloud Task publishes it at its time, as
 * every other post, so `video_state` is always PUBLISHED here.
 */

const FB_GRAPH = 'https://graph.facebook.com/v21.0';

/** Meta's limit for a video thumbnail. */
const COVER_MAX_BYTES = 10 * 1024 * 1024;
const COVER_TYPES = new Set(['image/jpeg', 'image/png']);

export type ReelVideo = { file: StoredFile; size: number; contentType: string; fileName: string };

type Fetch = typeof fetch;

async function graphError(step: string, response: Response): Promise<Error> {
  const text = await response.text();
  console.error(`Facebook reel ${step} error:`, { status: response.status, error: text });
  return new Error(`Facebook reel ${step} failed (${response.status}): ${text}`);
}

/**
 * Set the reel's cover from an image link (the workspace library, or any
 * public https link). Never throws: the reel publishes either way, and the
 * reason a cover was not set is logged.
 */
export async function setFacebookReelCover(input: {
  videoId: string;
  accessToken: string;
  imageUrl: string;
  fetchImpl?: Fetch;
  fetchImage?: typeof ssrfSafeFetch;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const fetchImage = input.fetchImage ?? ssrfSafeFetch;
  const fetchImpl = input.fetchImpl ?? fetch;
  try {
    const image = await fetchImage(input.imageUrl, { maxBytes: COVER_MAX_BYTES + 1, timeoutMs: 15_000 });
    if (!image.ok) return { ok: false, reason: `the cover link answered HTTP ${image.status}` };
    if (image.body.length > COVER_MAX_BYTES) return { ok: false, reason: "the cover is over Meta's 10 MB limit" };
    const declared = (image.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    const contentType = COVER_TYPES.has(declared) ? declared : declared === 'image/jpg' ? 'image/jpeg' : null;
    if (!contentType) return { ok: false, reason: 'the cover must be a JPEG or PNG image' };

    const form = new FormData();
    const bytes = image.body.buffer.slice(image.body.byteOffset, image.body.byteOffset + image.body.byteLength) as ArrayBuffer;
    form.append('source', new Blob([bytes], { type: contentType }), contentType === 'image/png' ? 'cover.png' : 'cover.jpg');
    form.append('is_preferred', 'true');
    form.append('access_token', input.accessToken);
    const res = await fetchImpl(`${FB_GRAPH}/${input.videoId}/thumbnails`, { method: 'POST', body: form });
    if (res.ok) return { ok: true };
    // error-reporting: log-only — an unreadable error body only shortens the logged reason.
    const text = (await res.text().catch(() => '')).slice(0, 300);
    return { ok: false, reason: `Facebook refused the reel cover (HTTP ${res.status}). ${text}` };
  } catch (error) {
    // error-reporting: log-only — the reel publishes without its cover; the caller logs the reason.
    return { ok: false, reason: error instanceof Error ? error.message : 'the cover could not be fetched' };
  }
}

/**
 * Publish one video as a Reel on the Page, with `description` as its caption
 * and, when given, `coverUrl` as its cover.
 */
export async function publishFacebookReel(
  account: SocialAccount,
  video: ReelVideo,
  options: { description: string; coverUrl?: string | null; fetchImpl?: Fetch },
): Promise<{ postId: string; publishedUrl: string }> {
  const accessToken = account.accessToken;
  if (!accessToken) throw new Error(`No Facebook access token found for account: ${account.accountName}`);
  const fetchImpl = options.fetchImpl ?? fetch;

  const seconds = await readStoredVideoDurationSeconds(video.file, video.size);
  const durationError = reelDurationProblem(seconds);
  if (durationError) throw new PreflightRejectionError(durationError);

  const start = await fetchImpl(`${FB_GRAPH}/${account.accountId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ upload_phase: 'start', access_token: accessToken }),
  });
  if (!start.ok) throw await graphError('upload start', start);
  const { video_id: videoId, upload_url: uploadUrl } = (await start.json()) as { video_id?: string; upload_url?: string };
  if (!videoId || !uploadUrl) throw new Error('Facebook reel upload start returned no video id or upload URL');

  const upload = await fetchImpl(
    uploadUrl,
    streamedInit({
      method: 'POST',
      headers: {
        Authorization: `OAuth ${accessToken}`,
        offset: '0',
        file_size: String(video.size),
        'Content-Length': String(video.size),
        'Content-Type': 'application/octet-stream',
      },
      body: storageRangeBody(video.file, 0, video.size - 1),
    }),
  );
  if (!upload.ok) throw await graphError('video upload', upload);

  // Before the finish, so the reel goes live with it.
  const coverUrl = options.coverUrl?.trim();
  if (coverUrl && /^https:\/\//i.test(coverUrl)) {
    const cover = await setFacebookReelCover({ videoId, accessToken, imageUrl: coverUrl, fetchImpl });
    if (!cover.ok) console.warn(`[facebook] reel cover not set: ${cover.reason}`, { videoId, accountId: account.id });
  }

  const description = options.description.trim();
  const finish = await fetchImpl(`${FB_GRAPH}/${account.accountId}/video_reels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      video_id: videoId,
      upload_phase: 'finish',
      video_state: 'PUBLISHED',
      ...(description ? { description } : {}),
      access_token: accessToken,
    }),
  });
  if (!finish.ok) throw await graphError('publish', finish);
  // error-reporting: log-only — a 2xx finish with an unreadable body is a published reel.
  const body = (await finish.json().catch(() => ({}))) as { success?: boolean };
  if (body.success === false) throw new Error(`Facebook reel publish answered success: false for video ${videoId}`);

  console.log(`✓ Published Facebook reel to ${account.accountName}: ${videoId}`);
  return { postId: videoId, publishedUrl: `https://www.facebook.com/reel/${videoId}` };
}
