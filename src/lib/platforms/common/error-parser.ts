import type { PlatformError } from '@/types/database';
import { googleErrorFields } from './google-error';
import { TikTokCreatorInfoError } from '@/lib/platforms/tiktok/creator-info';

/**
 * The advice returned when none of the branches below matched — i.e. when this
 * parser has no idea what the platform is complaining about.
 *
 * Exported and compared against by name rather than duplicated as a literal,
 * because "did we recognise this failure?" is now a decision and not just a
 * string: an unrecognised platform error is the one shape worth filing to
 * Error Tracking, since the fix is a new branch in this file or a bug in the
 * publisher. Everything the parser DOES recognise (expired token, rate limit,
 * duplicate, media too large) is a real-world outcome that needs a dashboard,
 * not a pull request.
 */
export const UNRECOGNISED_ADVICE = 'Please contact support if this issue persists.';

/**
 * A deterministic refusal raised by our own pre-flight checks, before the
 * platform API is ever called — e.g. a video longer than the platform's cap
 * (`checkVideoDuration`).
 *
 * It is neither a platform response nor a defect of ours: the content cannot
 * publish, a retry cannot change that, and the message is already the advice to
 * show the user. `parsePlatformError` recognises it — so `wasRecognised` is true
 * and no `$exception` is filed — and the publish route treats it as permanent so
 * Cloud Tasks does not retry it.
 */
export class PreflightRejectionError extends Error {
  /**
   * The brand `isPreflightRejection` actually tests. See that function: an
   * `instanceof` against this class is not reliable here.
   */
  readonly isPreflightRejection = true as const;

  constructor(message: string) {
    super(message);
    this.name = 'PreflightRejectionError';
  }
}

/**
 * A post's media was deleted from the library after the post was made. The
 * file is gone, so a retry cannot bring it back: every publisher refuses with
 * this instead of a plain Error, which Cloud Tasks retried five times
 * (Instagram, 2026-10-19).
 */
export const MEDIA_DELETED_MESSAGE =
  "This post's media is no longer in your library. Attach it again, then publish.";

/**
 * A post's media is a URL Antwork does not hold (a CDN link, another host).
 * The publishers read media from the workspace's storage, so a retry cannot
 * change the answer: it is a refusal. As a plain Error it was retried as a
 * transient 500 and filed `publish:instagram:unclassified` (2026-10-16, a
 * CloudFront JPEG attached over MCP).
 */
export const MEDIA_NOT_IN_LIBRARY_MESSAGE =
  "This post's media is a link Antwork does not store. Add the file to your media library, attach it, then publish.";

/**
 * A publisher's message for one attached file the platform refused
 * (`mediaFileAnswerError` in media-file-failure.ts): `<Platform> refused file
 * 2 of 3 "photo.jpg" (400): <body>`.
 */
const MEDIA_FILE_REFUSAL = /^(.+?) refused ((?:file \d+ of \d+|the file)[^()]*?) \(\d{3}\)/;

/**
 * The advice for a file the platform refused, naming it (#3556). Used only when
 * no more specific branch of `parsePlatformError` read the platform's answer: a
 * dead token or a missing Page permission keeps its own advice.
 */
export function mediaFileRefusalAdvice(errorMessage: string): string | null {
  const match = MEDIA_FILE_REFUSAL.exec(errorMessage);
  if (!match) return null;
  const [, platformName, file] = match;
  return `${platformName} refused ${file}, so nothing was posted. Check that the file meets ${platformName}'s requirements, or replace or remove it, then publish again.`;
}

/**
 * Is this our own pre-flight refusal?
 *
 * Deliberately NOT `instanceof`. The publisher that throws and the code that
 * catches land in different server chunks — the stack of the failure this fixes
 * shows the throw in `[root-of-the-server]__1heo28d._.js` and the route handler
 * in `_0wxj1nt._.js` — and each chunk carries its own copy of this module, so
 * the class the publisher constructs is not the class the catcher compares
 * against. Both `instanceof` sites returned false in production while the
 * source read as though they could not.
 *
 * The cost was not cosmetic. A YouTube Shorts video over the 3-minute cap is
 * the most deterministic failure this codebase has, and on 2026-08-30 it was
 * retried three times by Cloud Tasks, answered 500 each time, and filed as
 * `publish:youtube:unclassified` — an Error Tracking issue that feeds an
 * automated repair loop, for a video the user simply needs to trim. The same
 * throw exists in the TikTok and X publishers.
 *
 * A brand on the instance survives module duplication because it is read off
 * the object, not off a class identity.
 */
export function isPreflightRejection(error: unknown): error is PreflightRejectionError {
  return (
    error instanceof Error &&
    (error as Partial<PreflightRejectionError>).isPreflightRejection === true
  );
}

/**
 * Whether `parsePlatformError` understood this failure.
 *
 * Reads the parser's own output rather than re-deriving the branches, so the
 * two cannot drift.
 */
export function wasRecognised(parsed: PlatformError): boolean {
  return parsed.actionableAdvice !== UNRECOGNISED_ADVICE;
}

/**
 * Google's quota refusals, which do not look like anyone else's.
 *
 * Every other platform here signals "you are asking too often" with HTTP 429.
 * Google answers **403** and puts the real cause in `error.errors[].reason`,
 * so a quota-exhausted YouTube upload used to land in the 401/403 branch below
 * and be answered with "Authentication failed. Please reconnect your account."
 * That advice is not merely unhelpful, it is a wrong instruction: the account
 * is healthy, and a user who follows it disconnects a working channel,
 * reconnects it, and fails again identically.
 *
 * The two kinds are separated because they want opposite handling, and
 * collapsing them would be a second bug in the other direction:
 *
 *   `daily` — the per-project daily allocation, which resets at midnight
 *     Pacific. Cloud Tasks retries within a 30-second backoff window, so a
 *     retry cannot possibly succeed. Permanent, like TikTok's 24-hour cap.
 *
 *   `rate`  — the short-term per-100-seconds limit. This one clears on its own
 *     in seconds, so it is exactly what the retry budget is for. Transient.
 *
 * Matched on the reason tokens rather than the human-readable message, which
 * is localised and contains markup.
 */
export type GoogleQuotaKind = 'daily' | 'rate';

const GOOGLE_DAILY_QUOTA_REASONS = /\b(quotaexceeded|dailylimitexceeded|uploadlimitexceeded)\b/;
const GOOGLE_RATE_LIMIT_REASONS = /\b(ratelimitexceeded|userratelimitexceeded)\b/;

/**
 * YouTube refusing an upload because **Antwork's project** has used its uploads
 * for the day: 429, reason `rateLimitExceeded`, "Quota exceeded for quota
 * metric 'Video Uploads' and limit 'Video Uploads per day' of service
 * 'youtube.googleapis.com'". Shared by every user and reset at midnight
 * Pacific. Read as a short-term rate limit, it would be retried within seconds
 * and then fail for good (#3065). Not the
 * channel's own limit (`isYouTubeUploadLimit`), which the owner has to wait out.
 *
 * Also Antwork's own hold on the same allowance (`youtubeAllowanceWait`, #3493):
 * an upload kept back for the paid reserve reads as the same wait everywhere.
 */
export function isYouTubeProjectUploadQuota(errorMessage: string): boolean {
  const lower = errorMessage.toLowerCase();
  return lower.includes('video uploads per day') || lower.includes("quota metric 'video uploads'") ||
    lower.includes("youtube's daily upload allowance for antwork");
}

/**
 * YouTube refusing an upload because the **channel** has uploaded as many
 * videos as YouTube lets it in a day: 400, reason `uploadLimitExceeded`, "The
 * user has exceeded the number of videos they may upload." A `daily` quota for
 * handling (no retry can outwait it), but not ours: the advice used to say
 * "your daily youtube API quota is used up, it resets at midnight Pacific",
 * which describes Antwork's project quota, not the channel's own limit (2026-11-12..15, a
 * scheduled run whose every post hit it).
 */
export function isYouTubeUploadLimit(errorMessage: string): boolean {
  const lower = errorMessage.toLowerCase();
  return lower.includes('uploadlimitexceeded') || lower.includes('exceeded the number of videos');
}

export function googleQuotaKind(errorMessage: string): GoogleQuotaKind | null {
  const lower = errorMessage.toLowerCase();
  // Antwork's project allowance of uploads per day (`isYouTubeProjectUploadQuota`).
  // It arrives as 429 `rateLimitExceeded`, the short-term reason, so it is
  // matched before the reasons below or it would read as a rate limit.
  if (isYouTubeProjectUploadQuota(errorMessage)) return 'daily';
  // Daily first: `userRateLimitExceeded` and `quotaExceeded` can both appear in
  // one response, and the daily ceiling is the one that governs what to do.
  if (GOOGLE_DAILY_QUOTA_REASONS.test(lower)) return 'daily';
  if (GOOGLE_RATE_LIMIT_REASONS.test(lower)) return 'rate';
  return null;
}

/**
 * Parse error and generate actionable advice based on platform and error type
 */
/**
 * TikTok refusing a public Direct Post from the app:
 * `unaudited_client_can_only_post_to_private_accounts`, HTTP 403.
 *
 * The 403 used to land in the auth branch, so the user was told to reconnect
 * a healthy account, even on a post whose creator_info had offered
 * PUBLIC_TO_EVERYONE. Reconnecting changes nothing: the refusal is about the
 * app, not their token.
 */
/**
 * Threads refused to publish a container it does not have: code 24, subcode
 * 4279009, "The requested resource does not exist" (localised, e.g. "Media
 * niet gevonden"). Seen on text-only posts too. The publisher waits for the
 * container, publishes again after 5 s and then makes one fresh container
 * (`publishToThreads`), so an error that still carries it is final for this
 * post: task retries, each with a new container, got the same answer every
 * time. The route fails the post on the first attempt.
 */
export function isThreadsContainerNotReady(message: string): boolean {
  return message.includes('4279009')
}

export const THREADS_CONTAINER_GONE_ADVICE =
  "Threads lost the post Antwork prepared for it before it could go out, so nothing was posted. Nothing in the post needs changing: publish it again and Antwork prepares it for Threads afresh.";

export const INSTAGRAM_CONTAINER_NOT_READY_ADVICE =
  "Instagram was still processing this media when Antwork went to publish it, so nothing was posted. Nothing in the post needs changing: Antwork tries again automatically, and if Instagram is still processing it after the last try, publish it again in a few minutes.";

/** What the Instagram publisher throws when a container is still processing after its wait. */
export const INSTAGRAM_CONTAINER_NOT_READY = 'Instagram container not ready'

/**
 * An Instagram container that was still processing: either our own wait ran
 * out with it `IN_PROGRESS` (`INSTAGRAM_CONTAINER_NOT_READY`, thrown instead of
 * publishing it), or `media_publish` answered code 9007, subcode 2207027,
 * "Media ID is not available". Not about the post: a later attempt, with a new
 * container, publishes it, so the route retries it rather than failing it.
 */
export function isInstagramContainerNotReady(message: string): boolean {
  return message.includes('2207027') || message.includes(INSTAGRAM_CONTAINER_NOT_READY)
}

/**
 * Instagram failing to download the file from the URL it was given: 400, code
 * 9004, subcode 2207052, while creating the media container. Its `message`
 * ("Only photo or video can be accepted as media type") reads as a wrong file
 * type; only `error_user_msg` names the download. It can be temporary, so the
 * publisher asks again (`MEDIA_DOWNLOAD_RETRY_DELAYS_MS`) before this is final.
 */
export function isInstagramMediaDownloadFailure(message: string): boolean {
  return graphSubcode(message) === 2207052 || /"code"\s*:\s*9004\b/.test(message)
}

export const INSTAGRAM_MEDIA_DOWNLOAD_ADVICE =
  "Instagram could not download this post's media file from Antwork, so nothing was posted. This is usually temporary, and your connection is fine: publish it again in a few minutes.";

/**
 * Instagram blocking an action on the account: 403, code 4, subcode 2207051,
 * "Application request limit reached" with a localised "action blocked to
 * protect our community". A restriction Instagram puts
 * on an account it thinks is posting too fast or looks automated, not our
 * app's rate limit and not the token: it read as an auth failure and told the
 * user to reconnect a healthy account. Retrying while blocked extends it.
 */
export function isInstagramActionBlocked(message: string): boolean {
  return message.includes('2207051')
}

/**
 * Instagram restricting the account itself: 400, `OAuthException`, code 25,
 * subcode 2207050, "User access is restricted" (#3521). Meta's error reference
 * says the Professional account is inactive, checkpointed or restricted, and
 * the fix is for its owner to sign in to Instagram and complete what the app
 * asks; nothing about the post or the token. As a 400 it read as bad content
 * and sent the person to edit a post that was fine.
 */
export function isInstagramAccountRestricted(message: string): boolean {
  return message.includes('2207050') || message.toLowerCase().includes('user access is restricted')
}

/**
 * Facebook refusing to act as the Page because the connection lacks a Page
 * permission: 400, "Any of the pages_read_engagement, pages_manage_metadata,
 * pages_read_user_content, pages_manage_ads, pages_show_list or
 * pages_messaging permission(s) must be granted before impersonating a user's
 * page." The user turned a permission off when connecting (prd 2026-11-01..03,
 * one workspace, every scheduled photo post). A 400, so it read as bad content
 * and nobody was told the fix: reconnecting with the permissions on.
 */
export function isFacebookMissingPagePermission(message: string): boolean {
  const lower = message.toLowerCase()
  return lower.includes('before impersonating') ||
    (lower.includes('pages_read_engagement') && lower.includes('pages_manage_metadata'))
}

/**
 * Facebook holding a Page until its admin confirms their identity: 400,
 * "Confirm your identity before you can publish as this Page. Open the
 * Facebook app on your phone…" (reported by a user's AI with
 * report_issue). Nothing in the post is wrong and the connection is fine, so it
 * must not read as bad content (the 400 branch) or as a reconnect.
 *
 * Facebook words it in the account's language, so it is read from code 368's
 * subcode, 4854002, the same in every language. The English wording stays for
 * a stored message, which is cut before the subcode.
 */
export function isFacebookIdentityCheck(message: string): boolean {
  const lower = message.toLowerCase()
  return graphSubcode(message) === 4854002 ||
    (lower.includes('confirm your identity') && lower.includes('page'))
}

/** The advice for `isFacebookIdentityCheck`. `failureKind` compares against it: a stored localised message has no subcode left to read. */
export const FACEBOOK_IDENTITY_CHECK_ADVICE =
  "Facebook is asking this Page's admin to confirm their identity before anything can be published as the Page. Nothing is wrong with the post, and reconnecting will not help. Open the Facebook app on your phone, follow the identity confirmation it shows, then publish again.";

/** The `error_subcode` in a Graph API error body, wherever the body sits in the message; null without one. */
function graphSubcode(message: string): number | null {
  const match = message.match(/"error_subcode"\s*:\s*(\d+)/)
  return match ? Number(match[1]) : null
}

/**
 * Facebook refusing a Page token for an upload: 400, "This Page access token
 * belongs to a Page that …" (prd 2026-11-07, one photo post). The same post
 * published on its next attempt, so it is not a broken connection: advice to
 * publish again, and to reconnect only if it repeats. Not a reconnect, so the
 * account's health is left alone.
 *
 * When it does repeat (the same account refused again with no publish or
 * reconnect since, `isRepeatedFacebookPageTokenRefusal`, #3659), the publish
 * route stores `FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE` instead and the failure is
 * a reconnect: on prd 2026-11-30 a Page stayed refused for every scheduled Reel.
 */
export function isFacebookPageTokenMismatch(message: string): boolean {
  return message.toLowerCase().includes('page access token belongs to a page')
}

/** The advice for a Page-token refusal that repeated (#3659): reconnect first, as publishing again failed already. */
export const FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE =
  "Facebook refused this Page's access again, and nothing has published on this Page since the last refusal, so publishing again will not help. Reconnect Facebook in Settings > Social Connections and select this Page, then publish again.";

/**
 * Facebook refusing a write to the Page itself: 400, `GraphMethodException`,
 * code 100, "Unsupported request - method type: post" (prd 2026-11-24, #3305:
 * one photo post, three manual retries in four minutes), or the longer
 * "Unsupported post request. Object with ID … does not exist, cannot be loaded
 * due to missing permissions, or does not support this operation". The Page id
 * the upload is posted to is no longer reachable with the stored Page token (a
 * removed or switched Page), so no retry can succeed and the fix is a reconnect
 * that selects the Page. It read as bad media ("check your media files").
 */
export function isFacebookPageUnreachable(message: string): boolean {
  const lower = message.toLowerCase()
  return lower.includes('unsupported request - method type') || lower.includes('unsupported post request')
}

/**
 * Facebook limiting how often the account can act: 400, code 368, subcode
 * 1390008, "We limit how often you can post, comment or do other things in a
 * given amount of time…" (prd 2026-11-19 and 11-28, #3557: two Reels, at the
 * video upload's start). A posting rate limit on the account, not the file and
 * not the token. As a 400 whose wrapper says "media" and "video" it read as a
 * bad media file. Code 368 alone is not enough: the identity check shares it
 * (`isFacebookIdentityCheck`). No automatic retry: sending again at once can
 * extend the limit.
 */
export function isFacebookActionLimit(message: string): boolean {
  return message.includes('1390008') || message.toLowerCase().includes('we limit how often')
}

/**
 * Meta holding an Instagram or Threads account at a checkpoint. Two wordings:
 * - 400, "Error validating access token: You cannot access the app till you
 *   log in to www.instagram.com and follow the instructions given" (prd
 *   2026-10-23 to 10-25, two accounts);
 * - 400, "Error validating access token: This Instagram account needs to
 *   complete a checkpoint before it can access this app", and the same with
 *   "This Threads account" (#3148: one Instagram
 *   and one Threads post, both read as `platform_rejected`).
 * The user clears it in the app itself; it read as bad content, and
 * reconnecting before the checkpoint is cleared fails the same way.
 */
export function isInstagramCheckpoint(message: string): boolean {
  const m = message.toLowerCase()
  return m.includes('log in to www.instagram.com') || m.includes('needs to complete a checkpoint')
}

/**
 * The same Meta checkpoint on the Facebook login behind a Page: 400, "You
 * cannot access the app till you log in to www.facebook.com and follow the
 * instructions given" (prd 2026-11-29, #3619: one scheduled photo post). It
 * arrived on the photo upload, so it was wrapped as a refusal of the file and
 * told the person to replace an image that was fine. The owner clears it on
 * facebook.com; the token works again once they do, so a reconnect does nothing.
 * Its subcode, 459, says it in any language.
 */
export function isFacebookCheckpoint(message: string): boolean {
  return message.toLowerCase().includes('log in to www.facebook.com') ||
    (isMetaTokenError(message) && graphSubcode(message) === 459)
}

/** The advice for `isFacebookCheckpoint`; `failureKind` compares against it, as with `FACEBOOK_IDENTITY_CHECK_ADVICE`. */
export const FACEBOOK_CHECKPOINT_ADVICE =
  "Facebook is asking you to confirm something on your Facebook account before apps can post to this Page. Nothing is wrong with the post, and your connection is fine, so reconnecting will not help. Open facebook.com or the Facebook app, follow the notice there, then publish again.";

/** Meta's OAuth code 190, any subcode: the token was not accepted. */
function isMetaTokenError(message: string): boolean {
  return /"code"\s*:\s*190\b/.test(message)
}

/**
 * The subcodes of code 190 for a token Meta will never accept again:
 *   460  the password behind it changed,
 *   463  the session expired,
 *   467  the person logged out, or the token was otherwise invalidated,
 *   492  the person is no longer an admin of the Page.
 */
export const META_REVOKED_TOKEN_SUBCODES: ReadonlySet<number> = new Set([460, 463, 467, 492]);

/**
 * Meta refusing a token whose session is over: 400, OAuth code 190, "Error
 * validating access token: Session has expired on …" (also "The user has not
 * authorized application", "The session has been invalidated…"). It is a 400
 * and need not contain the word "invalid", so on a Facebook video upload it
 * read as bad content: `platform_rejected`, no reconnect prompt, and the next
 * post on the Page failed the same way (prd 2026-11-20, #3135).
 *
 * Instagram's checkpoint opens with the same words and is not a dead token
 * (`isInstagramCheckpoint`, and Facebook's `isFacebookCheckpoint`): the owner
 * clears a notice, a reconnect does nothing.
 *
 * In another language it is read from the subcode (`META_REVOKED_TOKEN_SUBCODES`).
 */
export function isMetaSessionExpired(message: string): boolean {
  const subcode = graphSubcode(message)
  const revoked = isMetaTokenError(message) && subcode !== null && META_REVOKED_TOKEN_SUBCODES.has(subcode)
  return (revoked || message.toLowerCase().includes('error validating access token')) &&
    !isInstagramCheckpoint(message) && !isFacebookCheckpoint(message)
}

/**
 * Meta refusing to refresh a token it will never accept again, read from the
 * Graph error body: code 190 with no subcode (Instagram also sends `0`) or a
 * revoked one. By code, because the wordings differ and some name neither
 * "expired" nor "invalid" ("The user has not authorized application …").
 * Never a checkpoint, which is a 190 too but leaves the token good.
 */
export function isMetaRefreshRevoked(body: string): boolean {
  if (!isMetaTokenError(body) || isInstagramCheckpoint(body) || isFacebookCheckpoint(body)) return false
  const subcode = graphSubcode(body)
  return !subcode || META_REVOKED_TOKEN_SUBCODES.has(subcode)
}

const META_PLATFORM_NAMES: Record<string, string> = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads' }

/** `isMetaSessionExpired` on a Meta platform: the platform's name for the advice, else null. */
export function metaExpiredSessionPlatform(platform: string, message: string): string | null {
  const name = META_PLATFORM_NAMES[platform.toLowerCase()]
  return name && isMetaSessionExpired(message) ? name : null
}

/**
 * Instagram refusing a person tagged on the media: 400, code 110, subcode
 * 2207018, "Invalid user id", localised `error_user_msg` ("No se puede acceder
 * a los siguientes usuarios"). The tagged account was renamed or deleted, is
 * private, or does not allow tags (prd 2026-11-11..12, three posts tagging the
 * same handle). `instagram/untaggable-users.ts` holds the handle so the next
 * post is refused before it is sent.
 */
export function isInstagramUntaggableUser(message: string): boolean {
  return message.includes('2207018')
}

/**
 * Instagram refusing a feed image's shape: 400, code 36003, "The aspect ratio
 * is not supported", which a user retried again and again. Feed
 * images must sit between 4:5 and 1.91:1.
 */
export function isInstagramAspectRatio(message: string): boolean {
  return message.includes('36003') || message.toLowerCase().includes('aspect ratio is not supported')
}

/**
 * X refusing a post because Antwork's X API spend cap for the month is
 * reached: 403, "Your monthly spend cap has been reached", type
 * `.../2/problems/spend-cap-reached`. X bills per post created, so the cap is
 * Antwork's, set in the X Developer Console; the user's token is fine, and it
 * must not read as an expired token that the user has to reconnect.
 */
/**
 * Pinterest refusing the Pin's destination link as spam: `code 9`, "Sorry! We
 * blocked this link because it may lead to spam." (or "may redirect to
 * spam"), sent as HTTP 429 (prd, 2026-11-12, two posts retried 5 times each).
 * It is a verdict on the link, not a rate limit, so no retry can succeed and
 * the user fixes it in the post. Read before the 429 branch.
 *
 * Also true for the site refusal (`isPinterestSiteNotAllowed`): both are
 * Pinterest refusing the link, so both are held like one (blocked-links.ts).
 */
export function isPinterestLinkBlocked(message: string): boolean {
  return message.toLowerCase().includes('blocked this link') || isPinterestSiteNotAllowed(message);
}

/**
 * Pinterest refusing Pins that link to the destination site: 400, `code 1`,
 * "Sorry! This site doesn't allow you to save Pins." (prd 2026-11-22, shown
 * as raw JSON, #3210). The site opted out of Pinterest or Pinterest restricts
 * it, so the same link fails every time; the user changes or removes it.
 */
export function isPinterestSiteNotAllowed(message: string): boolean {
  return /doesn['’]t allow you to save pins|does not allow you to save pins/.test(message.toLowerCase());
}

/**
 * X refusing the post's content with a 403, not the token: "Posts are limited
 * to a maximum of one cashtag" (prd, 2026-11-04), told to reconnect until then.
 * The publisher prefixes every 403 with "token may be expired", so this has to
 * be read before any auth branch.
 */
export function isXContentRefusal(message: string): boolean {
  return message.toLowerCase().includes('maximum of one cashtag') || isXLongPostRefused(message);
}

/**
 * X refusing a post over 280 from an account it does not let post long: 403,
 * "This account cannot create Posts longer than 280 characters. Shorten the
 * text, or subscribe to X Premium…" (prd 2026-11-25, #3415). It read as an
 * expired token. The stored `xSubscriptionType` still said Premium, so the
 * guard allowed 25,000; the publish route marks the account
 * (`xLongPostRefusedAt`) so the next long post is held to 280 at draft and
 * schedule time. A content refusal (`isXContentRefusal`).
 */
export function isXLongPostRefused(message: string): boolean {
  return /cannot create posts longer than/.test(message.toLowerCase());
}

/** What to do about an X post over 280 on an account held to 280: X's refusal and our own say the same. */
export const X_LONG_POST_FIX =
  'Trim it to 280, split it into a thread (Add to thread), or post it from an account with an X subscription, then publish again.';

/**
 * The X publisher's own refusal of a post over the account's current limit
 * (`accountTextLimit`), before any X call (#3492): a post queued while the
 * account read as a subscriber, then held to 280 by X's refusal of another.
 * A preflight, so it is a content fix. Kept under the 200 characters
 * `parsePlatformError` stores whole.
 */
export function xHeldTo280Message(characterCount: number): string {
  return `X holds this account to 280 characters, and this post is ${characterCount}. ${X_LONG_POST_FIX}`;
}

/**
 * X restricting the user's own account, not the token: 403, "Your account is
 * not permitted to access this feature." or "You are not permitted to perform
 * this action." (prd 2026-11-05, ten failures on one account). It read as an
 * expired token and told the user to reconnect, which grants the same
 * restricted account the same token. The account is locked, unverified or has
 * features suspended, and the user clears that in X. Read before any auth
 * branch, like the other X 403s.
 */
export function isXAccountRestricted(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('your account is not permitted to access this feature') ||
    lower.includes('you are not permitted to perform this action')
  )
}

export function isXSpendCap(message: string): boolean {
  const lower = message.toLowerCase()
  return (
    lower.includes('spend-cap-reached') ||
    lower.includes('spend cap has been reached') ||
    // The prepaid balance at zero (auto-recharge off): reported as HTTP 402
    // with "credits" wording, which X does not document. Antwork's the same
    // way: no X post can publish until credits are bought.
    /x api (auth )?error \(402\)/.test(lower) ||
    lower.includes('creditsdepleted') ||
    lower.includes('credits depleted') ||
    lower.includes('credits-depleted')
  )
}

/**
 * LinkedIn's share limit for a member without a verified profile: 429, "UGC
 * action was blocked because a share limit has been reached for unverified
 * members" (prd 2026-11-25, three posts on one account retried 14 times in
 * 16 minutes, #3309). It is a daily allowance on the member, not a short rate
 * limit, so no retry minutes later can succeed: the task stops, and the post
 * is held for one send 24 hours later (`linkedInShareLimitStep`, #3628),
 * which replaces this advice with the time. Read before the 429 branch.
 */
export function isLinkedInShareLimit(message: string): boolean {
  return message.toLowerCase().includes('share limit has been reached');
}

/**
 * TikTok's per-minute API limit (`429 rate_limit_exceeded`): the endpoint is
 * busy, not the creator capped. The next attempt a minute later goes through,
 * so it is retried, unlike `spam_risk_too_many_posts` (the day's posting cap).
 * Several TikToks published at once can all hit it.
 */
/**
 * TikTok holding the creator back from posting: creator_info answers
 * `spam_risk_user_banned_from_posting` (`TikTokCreatorInfoError`, kind
 * `blocked`). A hold on the account, not an outage (that is a 5xx or
 * `internal_error`): task retries minutes apart all got the same answer. The
 * route fails the post on the first attempt (`isTikTokRateLimit`, the
 * `spam_risk` rule) and the advice says to wait and send it again.
 */
export function isTikTokPostingBlocked(message: string): boolean {
  return message.includes('spam_risk_user_banned_from_posting')
}

export const TIKTOK_POSTING_BLOCKED_ADVICE =
  "TikTok is not letting this account post right now, so nothing was posted. It is a hold TikTok put on the account; your connection and the post are fine. Open TikTok to check the account for a notice, then publish it again later, or post it directly on TikTok.";

/**
 * TikTok's cap on videos waiting in the creator's app (`sendToApp`), as the
 * publisher words it (`TIKTOK_PENDING_SHARE_LIMIT_MESSAGE`). Matched on its
 * first words: the stored message is clipped at 200 characters. Our own
 * preflight, so the route never retries it; the owner clears it in TikTok.
 */
export function isTikTokPendingShareLimit(message: string): boolean {
  // `videos` until photo posts existed: failures stored with that wording stay recognised.
  return /^TikTok holds at most \d+ (posts|videos) waiting in your TikTok app/.test(message)
}

/**
 * TikTok refusing to download a photo post's images because the domain Antwork
 * serves them from (`photo-links.ts`) is not verified for the app. A 403 about
 * our setup: never the user's connection, and no retry changes it.
 */
export function isTikTokUrlUnverified(message: string): boolean {
  return message.includes('url_ownership_unverified')
}

export function isTikTokApiRateLimit(message: string): boolean {
  const lower = message.toLowerCase()
  if (lower.includes('spam_risk') || lower.includes('too_many_posts') || lower.includes('too many posts')) return false
  return lower.includes('rate_limit_exceeded') || /tiktok api error \(429\)/.test(lower)
}

/**
 * Pinterest refusing the app, not the user's token: 403 `code 6410`,
 * "Your application does not have access to read pinner data. Your
 * application must be approved for pinner data access." (an account
 * reconnected again and again and every publish still said "reconnect",
 * #3229), and `code 3`, "Your application does not have access to
 * this restricted feature". A fresh token gets the same answer, so a reconnect
 * cannot fix it. Read before any auth branch.
 */
/**
 * The advice on a post Pinterest refused this way (`isPinterestAppAccessRefused`),
 * in the words of #3230 and the connect banner (#3434). It is not a limit and
 * nothing resets, so it never says to retry later (#3707): a publish, a
 * reschedule or a reconnect gets the same 403.
 */
export const PINTEREST_APP_ACCESS_ADVICE =
  "Pinterest refuses Antwork's app access to this account (it says the app must be approved for it), so nothing was published. " +
  "This is on Antwork's side, not a posting limit: your connection is fine, so reconnecting will not help, and neither will publishing it again until it is resolved. " +
  'Post this Pin directly on Pinterest for now.';

export function isPinterestAppAccessRefused(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('your application does not have access') || lower.includes('application must be approved');
}

export function isTikTokUnauditedClient(message: string): boolean {
  return message.toLowerCase().includes('unaudited_client_can_only_post_to_private_accounts');
}

/**
 * The video fields YouTube can name in a 400, matched on Google's `location`
 * and `reason` (`google-error.ts`), with what YouTube takes for each.
 */
const YOUTUBE_REFUSED_FIELDS: Array<{ match: RegExp; label: string; rule?: string }> = [
  { match: /title/, label: 'title', rule: 'A title is at most 100 characters, without < or >.' },
  { match: /description/, label: 'description', rule: 'A description is at most 5000 bytes, without < or >.' },
  { match: /tag/, label: 'tags', rule: 'Tags come to at most 500 characters together, without < or >.' },
  { match: /categor/, label: 'category', rule: 'Pick one of the categories Antwork lists.' },
  { match: /language/, label: 'spoken language', rule: 'Use a language code such as "en", "es" or "pt-BR".' },
  { match: /publishat/, label: 'release time', rule: 'It has to be a time in the future.' },
  { match: /privacy/, label: 'visibility', rule: 'Use public, unlisted or private.' },
  { match: /madeforkids/, label: 'made-for-kids setting' },
  { match: /syntheticmedia/, label: 'altered or synthetic content setting' },
];

/**
 * Advice for a YouTube 400 whose Google body was kept (#3611): the field
 * YouTube refused when it names one, else what to check. Null when the
 * message carries no Google error.
 */
export function youtubeRefusalAdvice(errorMessage: string): string | null {
  const fields = googleErrorFields(errorMessage);
  if (!fields) return null;
  const said = `${fields.location ?? ''} ${fields.reason ?? ''}`.toLowerCase();
  const field = YOUTUBE_REFUSED_FIELDS.find((f) => f.match.test(said));
  const because = fields.reason ?? fields.location;
  if (field) {
    return `YouTube refused the video's ${field.label}${because ? ` (${because})` : ''}, so nothing was posted. ` +
      `${field.rule ? `${field.rule} ` : ''}Change it in the post's YouTube settings, then publish again.`;
  }
  const sentence = fields.message ? ` ("${fields.message.slice(0, 120)}")` : '';
  return `YouTube refused this video's details as invalid${sentence}${because ? `, reason ${because}` : ''}, without naming the field, so nothing was posted. ` +
    'Check the title (at most 100 characters), description, tags, category and spoken language in the post\'s YouTube settings, with no < or > in any of them, then publish again.';
}

export function parsePlatformError(
  error: unknown,
  platform: string,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _accountName?: string // Reserved for future use
): PlatformError {
  // TikTok's creator_info refusal says it for the user and keeps TikTok's code
  // apart (`tiktokCode`); the stored detail carries it, so the branches below,
  // the route and `failureKind` can tell a hold on the account from an outage.
  const errorMessage =
    error instanceof TikTokCreatorInfoError && error.tiktokCode
      ? `TikTok creator_info error (${error.tiktokCode}): ${error.message}`
      : error instanceof Error ? error.message : String(error);

  // Our own pre-flight refusal (e.g. video too long). Recognised so no
  // $exception is filed, and the message is already the advice for the user.
  if (isPreflightRejection(error)) {
    return {
      status: 'failed',
      errorMessage: errorMessage.length > 200 ? errorMessage.substring(0, 200) + '...' : errorMessage,
      actionableAdvice: errorMessage,
    };
  }

  let statusCode: number | undefined;
  let actionableAdvice: string = UNRECOGNISED_ADVICE;
  // Set by the branches whose advice is about the post at large, which a
  // refusal of one named file replaces (`mediaFileRefusalAdvice`).
  let genericAdvice = false;

  // Try to extract status code from error message
  const statusCodeMatch = errorMessage.match(/\((\d{3})\)/);
  if (statusCodeMatch) {
    statusCode = parseInt(statusCodeMatch[1], 10);
  }

  // Parse error message to determine actionable advice
  const lowerError = errorMessage.toLowerCase();
  const quotaKind = googleQuotaKind(errorMessage);

  // Google quota, first in the chain. It arrives as 403, so it must beat the
  // auth branch or it reads as an expired token; and its body can contain the
  // words "rate limit", so it must also beat the 429 branch. See
  // `googleQuotaKind` for why the two kinds are told apart.
  if (platform === 'youtube' && isYouTubeProjectUploadQuota(errorMessage)) {
    actionableAdvice = "YouTube's daily upload allowance for Antwork is used up. This is on Antwork's side, and your channel and connection are fine. Antwork publishes this video for you after the allowance resets at midnight Pacific Time.";
  }
  else if (platform === 'youtube' && isYouTubeUploadLimit(errorMessage)) {
    actionableAdvice = "YouTube limits how many videos a channel can upload in a day, and this channel has reached it. Your connection is fine. Schedule this video for at least 24 hours after the latest uploads, and space the next ones out. Verifying the channel at youtube.com/verify can raise the limit.";
  }
  else if (quotaKind === 'daily') {
    actionableAdvice = `Your daily ${platform} API quota is used up. It resets at midnight Pacific Time. This post was not published \u2014 reschedule it for after the reset.`;
  }
  else if (quotaKind === 'rate') {
    actionableAdvice = `${platform} is briefly limiting how fast we can send requests. This usually clears within a minute and the post will be retried automatically.`;
  }
  // Before the 403 auth branch, for the reason on `isTikTokUnauditedClient`.
  else if (platform === 'tiktok' && isTikTokUnauditedClient(errorMessage)) {
    actionableAdvice = 'TikTok refused to post this publicly from Antwork. This is on Antwork\'s side, and your connection is fine. Publish it again with the audience set to Only me (private), or post it directly on TikTok.';
  }
  // Before the 403 auth branch, for the reason on `isTikTokUrlUnverified`.
  else if (platform === 'tiktok' && isTikTokUrlUnverified(errorMessage)) {
    actionableAdvice = 'TikTok refused to download the photos from Antwork. This is on Antwork\'s side, and your connection and the post are fine. Post the photos directly on TikTok for now.';
  }
  // Before the 400 branch below: its message contains "media" (localised) and
  // would be read as a bad media file on a post that may have none.
  else if (platform === 'threads' && isThreadsContainerNotReady(errorMessage)) {
    actionableAdvice = THREADS_CONTAINER_GONE_ADVICE;
  }
  // Before the 400 branch, for the reason on `isInstagramContainerNotReady`.
  else if (platform === 'instagram' && isInstagramContainerNotReady(errorMessage)) {
    actionableAdvice = INSTAGRAM_CONTAINER_NOT_READY_ADVICE;
  }
  // Before the 400 branch, for the reason on `isInstagramMediaDownloadFailure`.
  else if (platform === 'instagram' && isInstagramMediaDownloadFailure(errorMessage)) {
    actionableAdvice = INSTAGRAM_MEDIA_DOWNLOAD_ADVICE;
  }
  // Before the 401/403 auth branch, for the reason on `isPinterestAppAccessRefused`.
  else if (platform === 'pinterest' && isPinterestAppAccessRefused(errorMessage)) {
    actionableAdvice = PINTEREST_APP_ACCESS_ADVICE;
  }
  // Before the 400 branch: the site refusal is about the link, not the media or the request.
  else if (platform === 'pinterest' && isPinterestSiteNotAllowed(errorMessage)) {
    actionableAdvice = "Pinterest doesn't allow Pins that link to this site. This is about the link, not your account or a limit, so sending it again fails the same way. Change the link or remove it, then publish again.";
  }
  // Before the 429 branch, for the reason on `isPinterestLinkBlocked`.
  else if (platform === 'pinterest' && isPinterestLinkBlocked(errorMessage)) {
    actionableAdvice = "Pinterest blocked this Pin's link as possible spam. This is about the link, not your account or a limit, so sending it again fails the same way. Change the link or remove it, then publish again.";
  }
  // Before the 429 branch, for the reason on `isLinkedInShareLimit`.
  else if (platform === 'linkedin' && isLinkedInShareLimit(errorMessage)) {
    actionableAdvice = "LinkedIn limits how many posts a member without a verified profile can share in a day, and this account has reached it. Your connection is fine, and sending it again today fails the same way. Reschedule this post for tomorrow and space the next ones out. Verifying your profile on LinkedIn can raise the limit.";
  }
  // Before the 403 auth branch and the cashtag one, for the reason on `isXLongPostRefused`.
  else if ((platform === 'x' || platform === 'twitter') && isXLongPostRefused(errorMessage)) {
    actionableAdvice = `X holds this account to 280 characters, and this post is longer. Your connection is fine, so reconnecting will not help. ${X_LONG_POST_FIX}`;
  }
  // Before the 403 auth branch, for the reason on `isXContentRefusal`.
  else if ((platform === 'x' || platform === 'twitter') && isXContentRefusal(errorMessage)) {
    actionableAdvice = 'X allows one cashtag ($SYMBOL) per post. Your connection is fine. Keep one cashtag, remove the others, then publish again.';
  }
  // Before the 403 auth branch, for the reason on `isXSpendCap`.
  else if ((platform === 'x' || platform === 'twitter') && isXSpendCap(errorMessage)) {
    actionableAdvice = "Antwork has reached its X posting limit for this month. This is on our side: your X connection is fine, so reconnecting will not help. We're on it; publish this post again later.";
  }
  // Before the 403 auth branch, for the reason on `isXAccountRestricted`.
  else if ((platform === 'x' || platform === 'twitter') && isXAccountRestricted(errorMessage)) {
    actionableAdvice = "X has restricted what this account can do through apps, so it refused the post. This is not your connection, so reconnecting will not help. Open X and check for a lock, a verification prompt (email or phone) or a notice about limited features, clear it, then publish again.";
  }
  // Before the 403 auth branch, for the reason on `isInstagramActionBlocked`.
  else if (platform === 'instagram' && isInstagramActionBlocked(errorMessage)) {
    actionableAdvice = 'Instagram is limiting what this account can do right now (it says the action is blocked to protect its community). Your connection is fine, so reconnecting will not help. Open Instagram to check for a notice, and try again in a few hours: posting again while blocked can extend it.';
  }
  // Before the 400 branch, for the reason on `isInstagramAccountRestricted`.
  else if (platform === 'instagram' && isInstagramAccountRestricted(errorMessage)) {
    actionableAdvice = "Instagram has restricted this account, so it refused the post. Nothing is wrong with the post, and your connection is fine, so reconnecting will not help. Open the Instagram app, clear the notice or restriction it shows on the account, then publish again.";
  }
  // Before the 400 branch, which would call either one bad content.
  else if (platform === 'instagram' && isInstagramCheckpoint(errorMessage)) {
    actionableAdvice = 'Instagram is asking you to confirm something on this account before apps can post. Open instagram.com or the Instagram app, follow the notice there, then publish again.';
  }
  // The same Meta checkpoint on a Threads account (#3148). Before the expired
  // session below, which opens with the same words and says to reconnect.
  else if (platform === 'threads' && isInstagramCheckpoint(errorMessage)) {
    actionableAdvice = "Threads is asking you to complete a checkpoint on this account before apps can post. Your connection is fine, so reconnecting will not help. Open the Threads app (or threads.net), follow the notice there, then publish again.";
  }
  // The same Meta checkpoint on the Facebook login behind a Page (#3619).
  // Before the expired session below, and before the file refusal it arrives
  // wrapped in (`mediaFileRefusalAdvice`), which would blame the image.
  else if (platform === 'facebook' && isFacebookCheckpoint(errorMessage)) {
    actionableAdvice = FACEBOOK_CHECKPOINT_ADVICE;
  }
  // Before the 400 branch, which would call it bad content. After the
  // checkpoint, which opens with the same words (`isMetaSessionExpired`).
  else if (metaExpiredSessionPlatform(platform, errorMessage)) {
    const name = metaExpiredSessionPlatform(platform, errorMessage);
    actionableAdvice = `Your ${name} connection has expired or was ended, so ${name} refused this post. Nothing is wrong with the post. Reconnect ${name} in Settings > Social Connections, then publish again.`;
  }
  // Before the 400 branch, which would call it bad content.
  else if (platform === 'facebook' && isFacebookIdentityCheck(errorMessage)) {
    actionableAdvice = FACEBOOK_IDENTITY_CHECK_ADVICE;
  }
  // Before the 400 branch, which would call it bad content.
  else if (platform === 'facebook' && isFacebookMissingPagePermission(errorMessage)) {
    actionableAdvice = 'Facebook says Antwork is missing a permission it needs to post as this Page. Reconnect Facebook in Settings > Social Connections and leave every Page permission switched on, then publish again.';
  }
  // Before the 400 branch, which would call it bad media.
  else if (platform === 'facebook' && isFacebookPageUnreachable(errorMessage)) {
    actionableAdvice = "Facebook says this Page can no longer be posted to through your connection: the Page may have been removed from it, or you no longer manage it. Nothing is wrong with the post, so publishing again fails the same way. Reconnect Facebook in Settings > Social Connections and select this Page, then publish again.";
  }
  // Before the 400 branch, which would call it bad media, and the 403 auth
  // branch (`isFacebookActionLimit`).
  else if (platform === 'facebook' && isFacebookActionLimit(errorMessage)) {
    actionableAdvice = "Facebook is limiting how often this account can post right now. Nothing is wrong with the file or the post, and your connection is fine, so reconnecting will not help. Wait a few hours before publishing again, and space the next posts out: posting again straight away can extend the limit.";
  }
  // A video Facebook refused as too large. The chunked upload (`facebook/video-upload.ts`)
  // replaced the single request that answered 413 for 44-57 MB Reels; this
  // stays for a file still too big for Facebook, so it is a known outcome
  // rather than `publish:facebook:unclassified`.
  else if (platform === 'facebook' && statusCode === 413) {
    actionableAdvice = 'Facebook refused this video as too large to upload. Use a smaller or shorter video (Facebook takes up to 1 GB and 20 minutes), then publish again.';
  }
  // Before the 400 branch, which would call it bad content.
  else if (platform === 'facebook' && isFacebookPageTokenMismatch(errorMessage)) {
    actionableAdvice = "Facebook refused this Page's access for this upload. Publish again; if it happens again, reconnect Facebook in Settings > Social Connections and select this Page.";
  }
  // Before the 400 branch, which would call it bad content (`untaggable-users.ts`).
  else if (platform === 'instagram' && isInstagramUntaggableUser(errorMessage)) {
    actionableAdvice = "Instagram couldn't tag one of the people tagged on this post: that account was renamed or deleted, is private, or doesn't allow tags. Your connection and the post are fine. Remove the tag or correct the username, then publish again.";
  }
  else if (platform === 'instagram' && isInstagramAspectRatio(errorMessage)) {
    actionableAdvice = 'Instagram only accepts feed images between 4:5 (portrait) and 1.91:1 (landscape). Crop the image to fit, then publish again.';
  }
  // Before the daily-cap branch, which its `spam_risk` code also matches.
  else if (platform === 'tiktok' && isTikTokPostingBlocked(errorMessage)) {
    actionableAdvice = TIKTOK_POSTING_BLOCKED_ADVICE;
  }
  // TikTok-specific rate limiting errors (check BEFORE generic 403 auth errors)
  else if (platform === 'tiktok' && (lowerError.includes('spam_risk') || lowerError.includes('too_many_posts') || lowerError.includes('too many posts'))) {
    actionableAdvice = 'TikTok has a limit on how many posts can be published through their API within 24 hours. Please wait and try again later, or post directly on TikTok.';
  }
  // TikTok's publish status answered FAILED with `fail_reason: internal`: an
  // error on TikTok's side while processing the video. The message carries no
  // status code, so without this branch it was filed as
  // `publish:tiktok:unclassified` (2026-11-03), though nothing in our code can
  // change it and publishing again worked 13 seconds later.
  else if (platform === 'tiktok' && /tiktok upload failed: internal\b/.test(lowerError)) {
    actionableAdvice = 'TikTok had an internal error while processing this post. This is on TikTok\'s side and usually clears quickly: publish it again in a minute.';
  }
  // TikTok downloads a photo post's images itself (`photo-links.ts`), and did
  // not get one. Publishing again makes new links.
  else if (platform === 'tiktok' && /tiktok upload failed: photo_pull_failed\b/.test(lowerError)) {
    actionableAdvice = 'TikTok could not download the photos from Antwork, so nothing was posted. Your connection and the photos are fine: publish it again.';
  }
  // TikTok's publish status answered FAILED because the video itself failed
  // one of its checks (`fail_reason: *_check_failed`). The file is the cause,
  // so publishing it again fails the same way; each reason names what to
  // change. `frame_rate_check_failed` was filed as
  // `publish:tiktok:unclassified` (2026-11-04).
  else if (platform === 'tiktok' && /tiktok upload failed: frame_rate_check_failed\b/.test(lowerError)) {
    actionableAdvice = 'TikTok refused this video because of its frame rate: it accepts 23 to 60 frames per second. Export the video again at 30 fps, then attach it and publish again.';
  }
  else if (platform === 'tiktok' && /tiktok upload failed: picture_size_check_failed\b/.test(lowerError)) {
    actionableAdvice = 'TikTok refused this post because of the resolution of its video or photos: each side of a video must be between 360 and 4096 pixels. Export the file again at 1080 x 1920, then attach it and publish again.';
  }
  else if (platform === 'tiktok' && /tiktok upload failed: duration_check_failed\b/.test(lowerError)) {
    actionableAdvice = 'TikTok refused this video because of its length: it is too short, or longer than TikTok allows this account to post. Trim it, then attach it and publish again.';
  }
  else if (platform === 'tiktok' && /tiktok upload failed: file_format_check_failed\b/.test(lowerError)) {
    actionableAdvice = 'TikTok could not read the file. Export the video again as an MP4 (H.264), or the photos as JPEG, then attach them and publish again.';
  }
  // TikTok's upload URL answered 404 twice: it expired or was used before the
  // video arrived, and the publisher already retried with a fresh one
  // (tiktok/upload-retry.ts, #3209). Before the generic 404 branch, which
  // would wrongly blame the account connection.
  else if (platform === 'tiktok' && /tiktok video upload failed \(404\)/.test(lowerError)) {
    actionableAdvice = 'TikTok closed the upload before the video finished sending. This is on TikTok\'s side, and your connection is fine: publish it again.';
  }
  // Before the 401 auth branch: the token is valid, but the Google identity it
  // belongs to has no YouTube channel (2026-10-18). "Reconnect" alone sends the
  // user back to the same account chooser to pick the same identity.
  else if (platform === 'youtube' && errorMessage.includes('youtubeSignupRequired')) {
    actionableAdvice = 'This Google login has no YouTube channel. Reconnect YouTube and, in the Google account chooser, pick the account that owns the channel.';
  }
  // Before the generic 400 branch, which could only say "check your media
  // files" or "doesn't meet youtube's requirements" (#3611).
  else if (platform === 'youtube' && statusCode === 400 && youtubeRefusalAdvice(errorMessage)) {
    actionableAdvice = youtubeRefusalAdvice(errorMessage)!;
  }
  // A blob over the PDS's limit. The publisher re-encodes images to fit, so
  // this is a video or a PDS with a lower cap than bsky.social's.
  else if (platform === 'bluesky' && (statusCode === 413 || lowerError.includes('blobtoolarge') || lowerError.includes('payloadtoolarge'))) {
    actionableAdvice = 'Bluesky refused this media file as too large. Use a smaller image, or a video under 100 MB.';
  }
  // Discord's "Request entity too large" (40005). The publisher refuses any
  // file over 10 MB before sending, so this is several files over the
  // request's total, or a server whose limit is lower than we assume.
  else if (platform === 'discord' && (statusCode === 413 || lowerError.includes('[40005]') || lowerError.includes('request entity too large'))) {
    actionableAdvice = 'Discord refused these attachments as too large. Keep each file under 10 MB, or attach fewer files.';
  }
  // A file over the server's own limit (each Mastodon server sets its own):
  // 413 from the web server, or 422 "File file size must be less than …".
  else if (platform === 'mastodon' && (statusCode === 413 || (statusCode === 422 && lowerError.includes('file size')))) {
    actionableAdvice = 'Your Mastodon server refused this media file as too large. Use a smaller image or a shorter video.';
  }
  // Before the auth branch: on Telegram there is no user token to expire.
  // Its 401 (see telegram/api.ts) is Antwork's bot losing the channel
  // (removed, demoted, or the channel gone), which the channel owner fixes by
  // adding it back.
  else if (platform === 'telegram' && (statusCode === 401 || statusCode === 403)) {
    actionableAdvice = "Antwork's bot can no longer post to this Telegram channel. Add the bot back to the channel as an administrator with the Post messages right, then reconnect the channel in Antwork.";
  }
  else if (platform === 'telegram' && lowerError.includes('too big')) {
    actionableAdvice = 'Telegram refused this file as too large. Bots can send photos up to 10 MB and videos up to 50 MB.';
  }
  // Slack: the publisher words every failure `Slack <method> failed (NNN):
  // <slack code>` (slack/api.ts). The channel refusals come first, before the
  // 400 branch, which would call them bad content; the dead token before the
  // generic auth branch, which would name the platform by its key.
  else if (platform === 'slack' && /: (channel_not_found|not_in_channel)\b/.test(lowerError)) {
    actionableAdvice = "You're no longer a member of this Slack channel, or it was deleted. Join the channel again in Slack, or connect another channel, then publish again.";
  }
  else if (platform === 'slack' && /: is_archived\b/.test(lowerError)) {
    actionableAdvice = 'This Slack channel is archived, so nothing can be posted in it. Unarchive it in Slack, or connect another channel, then publish again.';
  }
  else if (platform === 'slack' && /: (posting_to_channel_denied|restricted_action\w*)\b/.test(lowerError)) {
    actionableAdvice = "This Slack channel's settings don't let you post in it (posting may be limited to admins). Ask a Slack admin, or connect another channel.";
  }
  else if (platform === 'slack' && /: (file_type_not_allowed|file_uploads_disabled|file_uploads_except_images_disabled|user_is_external_guest)\b/.test(lowerError)) {
    actionableAdvice = "This Slack workspace doesn't let you upload this kind of file. Remove the attachment, or ask a Slack admin to allow uploads, then publish again.";
  }
  else if (platform === 'slack' && /: (file_upload_size_restricted|storage_limit_reached)\b/.test(lowerError)) {
    actionableAdvice = "Slack refused the file: this workspace limits upload size, or its file storage is full. Use a smaller file, or ask a Slack admin, then publish again.";
  }
  else if (platform === 'slack' && /: msg_too_long\b/.test(lowerError)) {
    actionableAdvice = 'Slack refused this message as too long. Keep it under 4,000 characters, then publish again.';
  }
  else if (platform === 'slack' && statusCode === 401) {
    actionableAdvice = "Your Slack connection no longer works: access was revoked, you left the Slack workspace, or the Antwork app was removed from it. Reconnect Slack in Connections.";
  }
  else if (platform === 'slack' && statusCode === 403) {
    actionableAdvice = 'Slack says Antwork is missing a permission it needs to post as you. Reconnect Slack in Connections and allow everything on its screen.';
  }
  // Before the 400 and auth branches, which would call these bad content or
  // a dead token and name the platform by its key.
  else if (platform === 'google_business' && statusCode === 400 && lowerError.includes('failed_precondition')) {
    actionableAdvice = 'Google refused this post for the business location: it is usually not verified yet, or suspended. Check the location in Google Business Profile, then publish again.';
  }
  else if (platform === 'google_business' && (statusCode === 401 || statusCode === 403)) {
    actionableAdvice = 'Your Google Business Profile connection no longer works: the access was revoked, or this Google account no longer manages the location. Reconnect Google Business Profile in Settings > Social Connections.';
  }
  else if (platform === 'google_business' && statusCode === 400 && (lowerError.includes('media') || lowerError.includes('photo') || lowerError.includes('image'))) {
    actionableAdvice = 'Google could not use this photo. Use a JPEG or PNG between 10 KB and 5 MB, at least 250 x 250 pixels.';
  }
  // Google answers a photo it cannot use (under 10 KB, for one) with a bare
  // `500 INTERNAL`. Still a 5xx, so it is retried (some are transient), but
  // the advice names the photo. The publisher words the operation
  // "post with photo" when one is attached.
  else if (platform === 'google_business' && statusCode !== undefined && statusCode >= 500 && lowerError.includes('post with photo')) {
    actionableAdvice = 'Google hit an internal error on this post, which usually means it could not use the photo. Use a JPEG or PNG between 10 KB and 5 MB, at least 250 x 250 pixels, then publish again.';
  }
  // Rate limiting (429) - check before authentication errors
  else if (statusCode === 429 || lowerError.includes('rate limit')) {
    actionableAdvice = `${platform} is temporarily limiting requests due to high usage. Please wait a few minutes and try again.`;
  }
  // Authentication errors (401, 403)
  else if (statusCode === 401 || statusCode === 403 || lowerError.includes('unauthorized') || lowerError.includes('auth error')) {
    if (lowerError.includes('token') && (lowerError.includes('expired') || lowerError.includes('refresh'))) {
      actionableAdvice = `Your ${platform} access token has expired. Please reconnect your ${platform} account in Settings > Social Connections.`;
    } else if (lowerError.includes('missing scopes') || lowerError.includes('missing permissions')) {
      actionableAdvice = `Your ${platform} account needs additional permissions. Please disconnect and reconnect your account to grant the required permissions.`;
    } else {
      actionableAdvice = `Authentication failed for ${platform}. Please reconnect your ${platform} account in Settings > Social Connections.`;
    }
  }
  // Content validation errors (400, 422)
  else if (statusCode === 400 || statusCode === 422 || lowerError.includes('invalid') || lowerError.includes('validation')) {
    // Every advice here but the duplicate one is about the post at large.
    genericAdvice = !lowerError.includes('duplicate');
    if (lowerError.includes('duplicate')) {
      actionableAdvice = `This content appears to be a duplicate. ${platform} may have already posted similar content recently.`;
    } else if (lowerError.includes('length') || lowerError.includes('character')) {
      actionableAdvice = `Your post content doesn't meet ${platform}'s length requirements. Please adjust your content.`;
    } else if (lowerError.includes('media') || lowerError.includes('image') || lowerError.includes('video')) {
      actionableAdvice = `There's an issue with your media files. Please check that your media files are in a supported format and within size limits.`;
    } else {
      actionableAdvice = `Your post content doesn't meet ${platform}'s requirements. Please review and adjust your content.`;
    }
  }
  // Server errors (500, 502, 503)
  else if (statusCode === 500 || statusCode === 502 || statusCode === 503 || lowerError.includes('server error')) {
    actionableAdvice = `${platform}'s servers are experiencing issues. Please try again in a few minutes. If the problem persists, contact support.`;
  }
  // Network/timeout errors
  else if (lowerError.includes('timeout') || lowerError.includes('network') || lowerError.includes('connection') || lowerError.includes('fetch failed') || lowerError.includes('enotfound') || lowerError.includes('econnrefused') || lowerError.includes('econnreset')) {
    actionableAdvice = `Connection issue with ${platform}. This is usually a temporary network problem. Please try again in a few minutes.`;
  }
  // Not found errors (404)
  else if (statusCode === 404 || lowerError.includes('not found')) {
    genericAdvice = true;
    actionableAdvice = `The ${platform} account or resource was not found. Please verify your account connection in Settings.`;
  }
  // X-specific errors
  else if (platform === 'x' || platform === 'twitter') {
    if (lowerError.includes('reconnect') || lowerError.includes('invalid token') || lowerError.includes('refresh token') || lowerError.includes('needs to be reconnected')) {
      actionableAdvice = 'Your X account needs to be reconnected. The authentication token has expired or been revoked. Please go to Social Media settings and reconnect your X account.';
    } else if (lowerError.includes('media')) {
      actionableAdvice = 'X media upload failed. Please ensure your media files are under 5MB (images) or 512MB (videos) and in supported formats.';
    } else if (lowerError.includes('duplicate')) {
      actionableAdvice = 'This tweet appears to be a duplicate. X may have already posted similar content recently.';
    }
  }
  // LinkedIn-specific errors
  else if (platform === 'linkedin') {
    if (lowerError.includes('duplicate')) {
      actionableAdvice = 'This content appears to be a duplicate. LinkedIn may have already posted similar content recently.';
    } else if (lowerError.includes('permission') || lowerError.includes('access')) {
      actionableAdvice = 'You don\'t have permission to post. Please check your LinkedIn account permissions and try reconnecting.';
    }
  }

  const fileAdvice = mediaFileRefusalAdvice(errorMessage);
  if (fileAdvice && (genericAdvice || actionableAdvice === UNRECOGNISED_ADVICE)) actionableAdvice = fileAdvice;

  // Build error object, only including statusCode if it's defined (Firestore doesn't allow undefined)
  const platformError: PlatformError = {
    status: 'failed',
    errorMessage: errorMessage.length > 200 ? errorMessage.substring(0, 200) + '...' : errorMessage,
    actionableAdvice,
  };
  
  if (statusCode !== undefined) {
    platformError.statusCode = statusCode;
  }
  
  return platformError;
}

