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

/**
 * TikTok privacy levels whose video id the API never returns: Get Post Status
 * fills `publicaly_available_post_id` "only when the post is public and has
 * passed moderation".
 */
export const TIKTOK_NON_PUBLIC_PRIVACY: ReadonlySet<string> = new Set(['SELF_ONLY', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR']);

/**
 * A public TikTok post that TikTok took (`PUBLISH_COMPLETE`) but has not made
 * public yet: moderation is still running, so there is no video id, no link,
 * and List Videos does not return it. The publish writes `processing: true` on
 * its `platformStatus.tiktok` entry; the metrics refresh (early reads at 15
 * minutes, 1 and 3 hours, then the 6-hourly schedule and every view) asks
 * TikTok again and clears it when the video id arrives.
 *
 * Also written, for any audience, when the publish worker stopped polling
 * before TikTok had taken the video at all. The same refresh fails the post if
 * TikTok then refuses the video or never finishes it: processing-outcome.ts.
 */
export function isTikTokProcessing(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const e = entry as { status?: unknown; processing?: unknown; publishedUrl?: unknown };
  return e.status === 'success' && e.processing === true && !e.publishedUrl;
}

/** What a processing TikTok post says, wherever it is reported (`isTikTokProcessing`). */
export const TIKTOK_PROCESSING_NOTE =
  'Processing on TikTok: TikTok accepted the post and is still processing or reviewing it, so it has no link yet ' +
  "and does not appear among the account's TikTok posts. Antwork checks TikTok again and adds the link once the " +
  'post is public. It is not failed: do not publish it again. If TikTok refuses it, or has not made it public a ' +
  'day after the publish, the post turns failed with that reason.';

/**
 * A TikTok publish id, never a video id. Video ids are all digits. Direct
 * Post's start `v_pub_`; an upload to the creator's inbox (`sendToApp`)
 * answers `v_inbox_file~…` / `v_inbox_url~…`. A photo post's start with `p_`
 * (`p_pub_url~…`).
 */
export function isTikTokPublishId(id: string | null | undefined): boolean {
  return typeof id === 'string' && /^[vp]_(pub|inbox)_/.test(id);
}

/**
 * Whether a `platformStatus.tiktok` entry is a photo post's: its publish id
 * starts with `p_`. `publishId` keeps that id after `postId` becomes the
 * public one; before then `postId` may be the only copy.
 */
export function isTikTokPhotoPost(entry: unknown): boolean {
  if (!entry || typeof entry !== 'object') return false;
  const { publishId, postId } = entry as { publishId?: unknown; postId?: unknown };
  const id = publishId ?? postId;
  return typeof id === 'string' && isTikTokPublishId(id) && id.startsWith('p_');
}

/**
 * A TikTok username: letters, digits, `.` and `_`, at most 24 characters.
 *
 * The connect asks only for `user.info.basic`, which has no `username`, so the
 * stored handle is the account's `display_name`. For many creators that is the
 * username; for others it is "Kênh Mẫu Thử", and `tiktok.com/@Kênh Mẫu Thử/…`
 * is a dead link (2026-10-22). A handle that cannot be a username builds no
 * profile link at all, which the cards already handle, rather than a broken
 * one. A video's own link does not need the username: `tiktokVideoUrl`.
 */
const TIKTOK_USERNAME = /^[A-Za-z0-9._]{1,24}$/;

const bareHandle = (handle: string | null | undefined): string | null => {
  const h = handle?.trim().replace(/^@/, '');
  return h && TIKTOK_USERNAME.test(h) ? h : null;
};

/**
 * `https://www.tiktok.com/@/video/{id}`: the video's link without a username.
 *
 * It is TikTok's own form: `tiktok.com/share/video/{id}` and
 * `m.tiktok.com/v/{id}.html` both redirect to it, and it opens the video
 * (checked 2026-11-18). The link used to need `@{username}`, which the connect
 * never has, so an account whose display name is not its username ("Example
 * Hours", username `example.hours`) got no link for a video TikTok had already
 * given us the id of. Null for a publish id, which is not a video id.
 */
export function tiktokVideoUrl(videoId: string | null | undefined): string | null {
  if (!videoId || !/^\d+$/.test(videoId)) return null;
  return `https://www.tiktok.com/@/video/${videoId}`;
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
 * Parse a status/fetch body without losing the video id.
 *
 * `publicaly_available_post_id` is a list of int64s sent as bare JSON numbers.
 * A video id is 19 digits, past 2^53, so `response.json()` rounds it to the
 * nearest double: 7611111111111111xxx came back as 7611111111111111000, and
 * every link and metrics read built on it pointed at a video that does not
 * exist. Any integer of 16 or more
 * digits is quoted before parsing; the body holds nothing else that long.
 */
export function parseTikTokStatusJson(text: string): StatusBody {
  return JSON.parse(text.replace(/([:[,]\s*)(-?\d{16,})(?=\s*[,\]}])/g, '$1"$2"')) as StatusBody;
}

/**
 * A numeric TikTok id that looks like a rounded double rather than TikTok's
 * own: past 2^53 and exactly what a double prints back. Only stored before
 * `parseTikTokStatusJson`; the refresh resolves these again from `publishId`.
 */
export function isLossyTikTokVideoId(id: string | null | undefined): boolean {
  if (typeof id !== 'string' || !/^\d{17,}$/.test(id)) return false;
  const n = Number(id);
  return !Number.isSafeInteger(n) && String(n) === id;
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
