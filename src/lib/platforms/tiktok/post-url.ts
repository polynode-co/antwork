/**
 * TikTok's publish id versus its video id. Pure helpers, safe in the browser
 * bundle (no firebase-admin); the status/fetch call is in publish-status.ts.
 *
 * Direct Post answers `init` with a `publish_id` (`v_pub_file~v2-1.…` for a
 * FILE_UPLOAD, `v_pub_url~…` for PULL_FROM_URL). That id tracks the upload and
 * nothing else: it is not the video's id, it does not make a URL, and the video
 * query endpoint the metrics refresh calls returns nothing for it.
 *
 * The video id only arrives through Get Post Status:
 * https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
 *
 *   POST https://open.tiktokapis.com/v2/post/publish/status/fetch/  {publish_id}
 *   data.status: PROCESSING_UPLOAD | PROCESSING_DOWNLOAD | SEND_TO_USER_INBOX
 *                | PUBLISH_COMPLETE | FAILED
 *   data.publicaly_available_post_id: list<int64> (TikTok's spelling)
 *     "populated only when the post is public and has passed moderation"
 *
 * So a followers-only, friends-only or private video never gets an id from the
 * API, and a public one gets it only once moderation is done, which can be
 * after the publish worker has stopped polling. Until then the stored
 * `platformStatus.tiktok.postId` is the publish id (it always was; downstream
 * readers rely on a postId being present), `publishId` keeps the publish id for
 * good, and the metrics refresh swaps `postId` for the video id when TikTok
 * hands it over (`resolveTikTokVideo` in metrics-refresh-service).
 * Rate limit: 30 requests per minute per access token.
 */

export interface TikTokPublishStatus {
  /**
   * PROCESSING_UPLOAD | PROCESSING_DOWNLOAD | SEND_TO_USER_INBOX |
   * PUBLISH_COMPLETE | FAILED, as TikTok sent it.
   */
  status: string | null;
  /** The public video id, once TikTok publishes it. */
  videoId: string | null;
  failReason: string | null;
}

/** A TikTok publish id, never a video id. Video ids are all digits. */
export function isTikTokPublishId(id: string | null | undefined): boolean {
  return typeof id === 'string' && id.startsWith('v_pub_');
}

const bareHandle = (handle: string | null | undefined): string | null => {
  const h = handle?.trim().replace(/^@/, '');
  return h ? h : null;
};

/** `https://www.tiktok.com/@{username}/video/{id}`, or null without both. */
export function tiktokVideoUrl(handle: string | null | undefined, videoId: string | null | undefined): string | null {
  const user = bareHandle(handle);
  if (!user || !videoId || isTikTokPublishId(videoId)) return null;
  return `https://www.tiktok.com/@${user}/video/${videoId}`;
}

/** The creator's profile, the honest link when the video's own is unknown. */
export function tiktokProfileUrl(handle: string | null | undefined): string | null {
  const user = bareHandle(handle);
  return user ? `https://www.tiktok.com/@${user}` : null;
}

export interface StatusBody {
  data?: {
    status?: string;
    fail_reason?: string;
    publicaly_available_post_id?: Array<string | number>;
    // Not in the docs; tolerated in case TikTok ever fixes the spelling.
    publicly_available_post_id?: Array<string | number>;
  };
  error?: { code?: string; message?: string };
}

/**
 * Read a status/fetch body. Throws on an API error (`error.code` other than
 * "ok"), which TikTok reports inside a 200.
 */
export function parseTikTokPublishStatus(body: StatusBody): TikTokPublishStatus {
  if (body.error?.code && body.error.code !== 'ok') {
    throw new Error(`TikTok status/fetch error: ${body.error.code}`);
  }
  const data = body.data ?? {};
  const ids = data.publicaly_available_post_id ?? data.publicly_available_post_id ?? [];
  const first = Array.isArray(ids) && ids.length > 0 ? String(ids[0]) : null;
  return {
    status: data.status ?? null,
    // Only a completed post's id is a real video id.
    videoId: data.status === 'PUBLISH_COMPLETE' && first && /^\d+$/.test(first) ? first : null,
    failReason: data.fail_reason || null,
  };
}
