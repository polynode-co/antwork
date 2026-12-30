import { recordUntaggableUsernames, refusedUsernames } from '@/lib/platforms/instagram/untaggable-users';
import { pinLink, recordBlockedLink } from '@/lib/platforms/pinterest/blocked-links';
import { recordXLongPostRefused } from '@/lib/platforms/x/subscription';
import { NextRequest, NextResponse } from 'next/server';
import { isComped } from '@/lib/billing/entitlements';
import { ownerHasComments } from '@/lib/billing/analytics-access';
import { tokenCanPublish } from '@/lib/socials/account-attention';
import { getAdminDb } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { capTierFromUser, countRecentPublishes, dailyCapFor, dailyCapForPost } from '@/lib/posts/daily-cap';
import { linksAreClickableInText, tagLinkSettings, tagOwnLinks, tagPostText } from '@/lib/social-utm';
import { threadPartsFor, type PublishResult } from '@/lib/platforms/common/thread-chain';
import {
  firstCommentFor,
  firstCommentMax,
  supportsFirstComment,
  FIRST_COMMENT_PAID_PLAN_MESSAGE,
  type FirstCommentOutcome,
} from '@/lib/platforms/common/first-comment';
import { postFirstComment } from '@/lib/comments/first-comment';
import { foldHashtags, HASHTAG_FIELD_PLATFORMS } from '@/lib/posts/fold-hashtags';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { verifyCronSecretRequest } from '@/lib/cron-secret';
import type { ScheduledPost, SocialAccount, PlatformError, PlatformSentToApp, PlatformSuccess } from '@/types/database';
import { isTikTokPendingShareHold } from '@/lib/platforms/tiktok/pending-share-hold';
import { TIKTOK_SEND_TO_APP } from '@/lib/platforms/tiktok/post-settings';
import { heldByUpload, HELD_BY_UPLOAD_MESSAGE } from '@/lib/youtube-uploads/store';
import { hasValidYouTubeConsent, holdForYouTubeConsent } from '@/lib/platforms/youtube/consent';
import {
  publishToLinkedIn,
  publishToX,
  publishToYouTube,
  publishToThreads,
  publishToFacebook,
  publishToInstagram,
  publishToTikTok,
  publishToPinterest,
  publishToBluesky,
  publishToDiscord,
  publishToMastodon,
  publishToTelegram,
  publishToGoogleBusiness,
  publishToSlack,
  parsePlatformError,
  wasRecognised,
  isPreflightRejection,
  isUploadOutcomeUnknown,
  isInstagramContainerNotReady,
  googleQuotaKind,
  isTikTokUnauditedClient,
  isTikTokApiRateLimit,
  isInstagramActionBlocked,
  isInstagramUntaggableUser,
  isXSpendCap,
  isXContentRefusal,
  isXLongPostRefused,
  isPinterestLinkBlocked,
  isLinkedInShareLimit,
  isPinterestAppAccessRefused,
  isXAccountRestricted,
  isFacebookMissingPagePermission,
  isFacebookPageUnreachable,
  isFacebookActionLimit,
  metaExpiredSessionPlatform,
} from '@/lib/platforms';
import { FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE, isFacebookPageTokenMismatch } from '@/lib/platforms/common/error-parser';
import { isRepeatedFacebookPageTokenRefusal } from '@/lib/platforms/facebook/page-token-refusal';
import { isTextRequired, publishTypeFor } from '@/lib/platforms/common/media-specs';
import { claimPublish, heldClaimOutcome, keepUnknownClaim, releasePublishClaim } from '@/lib/posts/publish-claim';
import { isPostGoneError, savedUnlessDeleted } from '@/lib/posts/post-gone';
import { getPlatformSpecs } from '@/lib/platforms/common/media-specs';
import { captureServer } from '@/lib/server-analytics';
import { googleErrorEventFields } from '@/lib/platforms/common/google-error';
import { networkCauseFields } from '@/lib/platforms/common/network-cause';
import { failureKind } from '@/lib/posts/failure-kind';
import { retrySurfaceOf } from '@/lib/posts/retry-surface';
import { heldGaveUpFields, isRecoverableOnOurSide, linkedInShareLimitStep, ourSideFailureKind, ourSideRetryAfter, withinOurSideWindow } from '@/lib/posts/our-side-failure';
import { LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE, linkedInShareLimitWaitAdvice } from '@/lib/posts/linkedin-share-limit';
import { returnYouTubeUploadSlot, takeYouTubeUploadSlot, workspaceHasPaidPlan, youtubeAllowanceGaveUp, youtubeAllowanceWait } from '@/lib/posts/youtube-upload-allowance';
import { EVENTS } from '@/lib/events';
import { reportServerError } from '@/lib/server-error-reporting';
import { log } from '@/lib/log';
import { emitAccountEvent, emitPostEvent } from '@/lib/webhooks/emit';
import { PLATFORM_HOLD_FIELDS, platformHold, platformHoldAdvice, platformHoldKindFor } from '@/lib/socials/platform-hold';
import { rememberPostDefaults } from '@/lib/platforms/post-defaults';
import { queueEarlyReads } from '@/lib/metrics/early-reads';
import { dropDraftPostsCache } from '@/lib/platforms/common/fetch-platform-posts';

const adminDb = getAdminDb();

/**
 * Must match `retry_config.max_attempts` in the infrastructure repo.
 *
 * Cloud Tasks reports the retry count on every dispatch, 0 on the first
 * attempt, so the last attempt is `MAX_TASK_ATTEMPTS - 1`. The route needs to
 * know which attempt it is on, because giving up is a decision that belongs to
 * the last one and to nobody else.
 */
const MAX_TASK_ATTEMPTS = 5;

/** Which attempt this dispatch is. 0 when absent (a direct call, or a test). */
function taskRetryCount(request: NextRequest): number {
  const raw = request.headers.get('x-cloudtasks-taskretrycount');
  const parsed = raw === null ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

/**
 * The dispatching task's full name, or null on a direct call.
 *
 * The only stable per-task identity Cloud Tasks gives us, and the only way to
 * tell "the task we scheduled finally died" from "a stale task fired". Worth
 * recording precisely because the queue keeps nothing: once attempts run out
 * the task is discarded and this string is the last trace it existed.
 */
function taskName(request: NextRequest): string | null {
  return request.headers.get('x-cloudtasks-taskname');
}

/**
 * Why publish analytics live here and not in the browser.
 *
 * This route is the only place a post genuinely becomes published or failed —
 * it is the Cloud Tasks worker, and it runs for BOTH "post now" and scheduled
 * posts. The composer used to fire `post_published` itself, which meant a post
 * scheduled for next Tuesday produced no publish event at all when it actually
 * went out, and a failure produced nothing ever. Neither is recoverable from
 * the client: there is no page open.
 *
 * Every capture is awaited. Cloud Run reclaims CPU the moment the response is
 * written, so an un-awaited send is routinely lost.
 */

/**
 * `ScheduledPost.scheduledFor` is typed `Date` but the Admin SDK hands back a
 * Firestore `Timestamp`, and older docs can carry either. Never throws — a
 * missing lateness reading must not fail a publish that succeeded.
 */
function toMillis(value: unknown): number | null {
  if (value instanceof Date) return value.getTime();
  if (value && typeof (value as { toMillis?: unknown }).toMillis === 'function') {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

/**
 * Lifetime published count for the owner, so the person carries a live
 * `posts_published_total`.
 *
 * A person property rather than a count of events, because the segments that
 * matter — "paying and never published", "trial ending, still at zero" — ask
 * about a user's whole history. An event count only ever answers for the window
 * it is queried over, and a person who published once a year ago is not the same
 * as one who never has.
 *
 * Runs after the status write above, so the post being published is included.
 * Best-effort: a failed count must not cost us the event.
 */
async function countPublishedPosts(ownerId: string | undefined | null): Promise<number | null> {
  if (!ownerId) return null;
  try {
    const snap = await adminDb
      .collection('posts')
      .where('ownerId', '==', ownerId)
      .where('status', '==', 'published')
      .count()
      .get();
    return snap.data().count;
  } catch {
    // error-reporting: log-only — an optional count; null is a valid answer for
    // the caller
    return null;
  }
}

/** Coarse, queryable failure classes. Deliberately few — a `reason` with a
 *  hundred values is a message field, and cannot be grouped in a funnel. */
type PublishFailureReason =
  | 'no_text'
  | 'no_account'
  | 'account_unhealthy'
  // Connected but never paid for: a usage-billed account past the free
  // allowance whose checkout was left unfinished. Split from
  // `account_unhealthy`, which it was reported as (with "reconnect" advice)
  // until 2026-10-08.
  | 'account_unpaid'
  // Paused above the Free/Pro plan's account limit (`billingState: paused`).
  | 'account_paused'
  // Bound to an account the user disconnected (`billingState: released`) or
  // whose document is gone. Split from `account_unhealthy` on 2026-10-13: the
  // fix is to move the post to another account, not to reconnect.
  | 'account_disconnected'
  // The platform refused the account's token mid-publish (expired, revoked,
  // session invalidated): the connection died, not the post. Split out of
  // `platform_rejected` on 2026-10-07, which until then counted a dead token
  // and a refused caption as the same thing.
  | 'token_invalid'
  // The account hit Antwork's own rolling-24h cap for this platform
  // (`DAILY_POST_CAPS`, by platform and plan). Ours, not the platform's: it
  // protects shared API quota and the app's standing with X and Meta. Added
  // 2026-10-13 for X, every platform since 2026-10-14.
  | 'daily_cap'
  // Instagram blocked the account's actions within the last day
  // (`platform-hold.ts`): held without calling Instagram, which could extend it.
  // Also a video for the creator's TikTok app, stopped because TikTok had just
  // refused another one for too many waiting there (`pending-share-hold.ts`).
  | 'platform_hold'
  // A YouTube upload kept back for the paid reserve of our project's daily
  // allowance (`takeYouTubeUploadSlot`, #3493): not sent, it waits for the reset.
  | 'youtube_upload_reserve'
  // The file is approved for this channel on the YouTube page, which sends it.
  | 'youtube_already_approved'
  | 'platform_rejected'
  | 'transient'
  // Reached its slot already marked failed — dead on arrival, usually because
  // the Cloud Task write failed back in posts/create.
  | 'already_failed'
  // The last delivery attempt found another delivery's publish claim still
  // held: that one died mid-call (an instance killed out of memory, #2924),
  // and nothing says whether the post reached the platform.
  | 'publish_interrupted'
  // Loaded but unpublishable: no workspace binding.
  | 'no_workspace'
  // The task dispatched for a post that is no longer there. Usually benign — a
  // deleted post whose task outlived `cancelScheduledPost` — but it burned all three attempts
  // in silence, so it counts.
  | 'post_not_found'
  // OIDC verification refused the dispatch. Every attempt fails identically and
  // the post is never touched, so this is the one failure the post document
  // itself can never show.
  | 'unauthorized'
  // Anything the route did not anticipate, including a failure of the status
  // write AFTER a successful publish — which is the nastiest case, because the
  // post really did go out and nothing records it.
  | 'unexpected';

async function capturePublishFailure(
  post: ScheduledPost,
  platform: SupportedPlatform,
  postId: string,
  reason: PublishFailureReason,
  extra?: Record<string, unknown>,
): Promise<void> {
  // Two destinations, deliberately. PostHog answers "which user lost a post";
  // the log line backs the log-based metric in the infrastructure repo that answers
  // "is publishing broken right now". Emitted from the same function so the
  // `reason` taxonomy cannot drift between them.
  //
  // `event` is the discriminator the metric filters on — keep it in step. It
  // also skips lines with `retryable: true`, attempts Cloud Tasks will make
  // again, so a post retried N times counts once: every call passes `retryable`.
  log.warn('publish completed', {
    event: 'publish_completed',
    // `capped` is a refusal we chose, not a publish that broke, so it stays
    // out of the publish-failure metric and its alert. One account hitting its cap again and
    // again would page as an X outage. The YouTube reserve's
    // holds are chosen the same way.
    outcome: reason === 'daily_cap' || reason === 'youtube_upload_reserve' || reason === 'youtube_already_approved' ? 'capped' : 'failed',
    platform,
    reason,
    postId,
    workspaceId: post.workspaceId,
    ...extra,
  });

  // A YouTube upload Antwork had been holding, now failed for good. The mark
  // goes first: with it, the hourly cron would send the post again after its
  // owner was told it did not go out. Gone already where the caller dropped it.
  const heldGaveUp =
    post.ourSideFailure?.kind === 'youtube_upload_quota' &&
    extra?.retryable === false && reason !== 'already_failed' && !extra.retry_after;
  if (heldGaveUp) {
    await savedUnlessDeleted(postId, getAdminDb().collection('posts').doc(postId).update({ ourSideFailure: FieldValue.delete() }));
  }

  await captureServer(post.ownerId, EVENTS.POST_PUBLISH_FAILED, {
    platform,
    post_id: postId,
    workspace_id: post.workspaceId,
    reason,
    created_via: post.createdVia ?? 'unknown',
    trigger: post.publishTrigger ?? 'scheduled',
    // Who re-queued it, when `trigger` is `retry` (#3041); null otherwise.
    retry_surface: retrySurfaceOf(post),
    ...heldGaveUpFields(heldGaveUp, postId),
    ...extra,
  });

  // A webhook only for a post that is now dead: an attempt Cloud Tasks will
  // retry is not news, and `already_failed` is a duplicate dispatch of one the
  // receiver already heard about. `emitPostEvent` re-reads the post and sends
  // nothing unless it really is `failed`. Nor for a post held for a send at a
  // known time (`retry_after`: a YouTube reset, LinkedIn's share limit): it is
  // still going out, and its outcome sends its own event (#3628).
  if (extra?.retryable !== true && reason !== 'already_failed' && !extra?.retry_after) {
    await emitPostEvent('post.failed', postId, post.workspaceId);
  }
}

/**
 * The same log line as `capturePublishFailure`, for dispatches that die before
 * a post is in hand.
 *
 * The 401 and 404 returns used to emit nothing at all — no log line, no
 * Firestore write, no PostHog event — so a task could burn every attempt
 * and leave no trace anywhere. Dispatches did exactly that and were absent from every metric.
 * The outer catch reported an exception but no `publish_completed`, which
 * kept it out of the publish-failure metric for the same reason.
 *
 * The two malformed-dispatch 400s (no postId, unsupported platform) stay
 * silent: they mean the enqueuing service built a bad task, which is a bug in
 * our own code rather than an operational failure class, and neither has ever
 * fired. (Naming that service here would trip the deliberately blunt scan in
 * test/unit/post-scheduled-coverage.test.ts, which reads any mention of it as
 * "this route schedules tasks".)
 *
 * No `captureServer` here on purpose: there is no post, so no `ownerId`, and an
 * unattributed person event is worse than no person event. The log line is what
 * the failure metric in the infrastructure repo counts, and that is the point.
 */
function captureUnattributableFailure(
  platform: string,
  postId: string | undefined,
  reason: Extract<PublishFailureReason, 'unauthorized' | 'unexpected'>,
  extra?: Record<string, unknown>,
): void {
  log.warn('publish completed', {
    event: 'publish_completed',
    outcome: 'failed',
    platform,
    reason,
    postId: postId ?? null,
    ...extra,
  });
}

/**
 * The answer for a post its owner deleted before anything of it went out.
 *
 * Nothing failed: the user removed the post, or the composer replaced it with a
 * fresh document, and the replacement carries its own task. Answered 200 so
 * Cloud Tasks stops here; a 404 is retried, and each retry would count as a
 * publish failure, enough for the publish-failure metric to alert on one
 * deleted post. Logged as `skipped`, which that metric ignores, because this
 * line is the only record there can be.
 */
function skipDeletedPost(platform: string, postId: string, retryCount: number): NextResponse {
  log.info('publish completed', {
    event: 'publish_completed',
    outcome: 'skipped',
    platform,
    reason: 'post_not_found',
    postId,
    attempt: retryCount + 1,
  });
  return NextResponse.json({ skipped: true, reason: 'post_not_found' });
}

/**
 * The answer for a post deleted while the platform was accepting it: it went
 * out, and there is no document left to record that on. 200, so no other
 * delivery is made. The log line is the only trace of the live copy, so it
 * carries what finds it.
 */
function publishedDeletedPost(
  platform: string,
  postId: string,
  retryCount: number,
  result: (PublishResult & { publishId?: string }) | undefined,
): NextResponse {
  log.warn('publish completed', {
    event: 'publish_completed',
    outcome: 'published',
    platform,
    reason: 'post_deleted_during_publish',
    postId,
    attempt: retryCount + 1,
    platformPostId: result?.postId ?? result?.publishId ?? null,
    publishedUrl: result?.publishedUrl ?? null,
  });
  return NextResponse.json({
    message: `Published to ${platform}, but the post was deleted while it was going out`,
    postId, platform, status: 'success', reason: 'post_deleted_during_publish',
    publishedPostId: result?.postId,
    publishedUrl: result?.publishedUrl,
  });
}

const SUPPORTED_PLATFORMS = [
  'linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack',
] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

function extractAccountId(post: ScheduledPost): string | undefined {
  return typeof post.accountId === 'string' && post.accountId ? post.accountId : undefined;
}

async function loadAccount(accountId: string): Promise<SocialAccount | null> {
  const snap = await adminDb.collection('social_accounts').doc(accountId).get();
  if (!snap.exists) return null;
  const data = snap.data();
  return {
    id: snap.id,
    ...data,
    connectedAt: data?.connectedAt?.toDate(),
    lastSyncAt: data?.lastSyncAt?.toDate(),
    expiresAt: data?.expiresAt?.toDate(),
    lastHealthCheckAt: data?.lastHealthCheckAt?.toDate(),
  } as SocialAccount;
}

function withFoldedHashtags(post: ScheduledPost): ScheduledPost {
  const text = post.content?.text ?? '';
  const folded = foldHashtags(text, post.content?.hashtags);
  return folded === text ? post : { ...post, content: { ...post.content, text: folded } };
}

async function publishWithPlatform(
  platform: SupportedPlatform,
  account: SocialAccount,
  post: ScheduledPost,
): Promise<(PublishResult & { publishId?: string; sentToApp?: boolean; processing?: boolean }) | undefined> {
  switch (platform) {
    case 'linkedin':  return publishToLinkedIn(account, post);
    case 'x':         return publishToX(account, post);
    case 'youtube':   return publishToYouTube(account, post);
    case 'threads':   return publishToThreads(account, post);
    case 'facebook':  return publishToFacebook(account, post);
    case 'instagram': return publishToInstagram(account, post);
    case 'tiktok':    return publishToTikTok(account, post);
    case 'pinterest': return publishToPinterest(account, post);
    case 'bluesky':   return publishToBluesky(account, post);
    case 'discord':   return publishToDiscord(account, post);
    case 'mastodon':  return publishToMastodon(account, post);
    case 'telegram':  return publishToTelegram(account, post);
    case 'google_business': return publishToGoogleBusiness(account, post);
    case 'slack':     return publishToSlack(account, post);
  }
}

/**
 * Publish a post to its single bound social account.
 *
 * Called by Cloud Tasks, one task per post. Status codes:
 *   - 200: success or already-done
 *   - 400: validation / permanent error (no retry)
 *   - 410: requires user action — reconnect (no retry)
 *   - 500: transient (Cloud Tasks retries)
 */
/**
 * What a Cloud Task is answered when the route has finished with a post it
 * will never publish: the post is marked `failed`, the reason is on it, and
 * `post_publish_failed` is sent. 200, because the task did its job.
 *
 * These branches answered 400 / 402 / 409 / 410. Cloud Tasks counts any non-2xx
 * as a failed attempt and dispatches the task again, where it was answered
 * `already_failed`. So one customer reaching YouTube's daily upload limit
 * counted as task failures on top of publish failures, and the task-failures
 * alert is for tasks that cannot be delivered or a route that crashes. A failure worth another attempt still answers
 * non-2xx, and so does the last attempt of a transient one.
 */
const RECORDED_REFUSAL = 200;

export async function POST(request: NextRequest, props: { params: Promise<{ platform: string }> }) {
  const params = await props.params;
  // Hoisted so the outer catch can name the post. Without it, an unexpected
  // failure was `console.error` only — not even reported to Error Tracking —
  // and there was no way to find which post died.
  let failedPostId: string | undefined;
  try {
    // `CRON_SECRET`: a self-hosted copy with no queue, whose
    // `/api/cron/publish-due` sends this request (`queueless-publish.ts`).
    if (!(await verifyGoogleOidcRequest()) && !(await verifyCronSecretRequest())) {
      // Only for a real dispatch. This route is reachable on the public
      // hostname, so logging every rejected POST would let any passing scanner
      // feed the publish-failure metric and trip the >3/hour alert. The Cloud Tasks
      // header is what separates our own task failing OIDC — the case worth
      // knowing about, because every attempt then fails identically and the
      // post document is never touched — from a drive-by probe. A spoofed
      // header buys an attacker one log line and nothing else.
      if (taskName(request) !== null) {
        captureUnattributableFailure(params.platform, undefined, 'unauthorized', {
          retryable: false,
          attempt: taskRetryCount(request) + 1,
          max_attempts: MAX_TASK_ATTEMPTS,
        });
      }
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 },
      );
    }

    const { postId } = await request.json();
    failedPostId = postId;
    const platform = params.platform as SupportedPlatform;

    if (!postId) return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    if (!SUPPORTED_PLATFORMS.includes(platform)) {
      return NextResponse.json({ error: `Unsupported platform: ${platform}` }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const postSnap = await postRef.get();
    if (!postSnap.exists) {
      // A deleted post whose task outlived it.
      return skipDeletedPost(platform, postId, taskRetryCount(request));
    }
    // `data()` carries no document id, and a publisher may key on it: Mastodon's
    // Idempotency-Key was `antwork-undefined` for every post, so Mastodon
    // answered posts 2-4 of a live test with post 1 (2026-10-24).
    const stored = { ...(postSnap.data() as ScheduledPost), id: postSnap.id };
    // Hashtags a draft stored apart from its copy (`content.hashtags`, MCP
    // drafts written before the agent service folded them in) go into the text
    // here, since no text publisher reads the array. YouTube keeps them as
    // video tags instead: its text doubles as the title fallback.
    const post: ScheduledPost = HASHTAG_FIELD_PLATFORMS.has(platform)
      ? stored
      : withFoldedHashtags(stored);

    // Skip if already published (re-fire of a stale Cloud Task).
    const existing = post.platformStatus?.[platform];
    const alreadySuccess =
      existing === 'success' ||
      (typeof existing === 'object' && existing !== null && 'status' in existing && existing.status === 'success');
    if (alreadySuccess) {
      return NextResponse.json({
        message: `Platform ${platform} already published`,
        postId, platform, status: 'skipped',
      });
    }

    if (post.status !== 'scheduled') {
      // Returns 200 so Cloud Tasks stops retrying, which is right — but a post
      // that reaches its slot already marked `failed` (e.g. by
      // posts/create when the task write blew up) dies here permanently, and
      // used to do so in total silence.
      //
      // Only on the FIRST delivery attempt. Cloud Tasks retries a failed
      // publish seconds later, by which time our own earlier attempt has
      // already marked the post `failed` and already reported why — so this
      // branch fired a second `post_publish_failed` for the same event and
      // roughly doubled the failure count: `account_unhealthy` then
      // `already_failed` ten seconds later, `platform_rejected` then
      // `already_failed`.
      //
      // A retry count of 0 means nobody has published this task before, so a
      // `failed` status genuinely predates the dispatch — which is the case
      // this branch was written for and the only one it still reports.
      if (post.status === 'failed' && taskRetryCount(request) === 0) {
        await capturePublishFailure(post, platform, postId, 'already_failed', {
          retryable: false,
        });
      }
      return NextResponse.json(
        { message: 'Post is not in scheduled state', status: post.status },
        { status: 200 },
      );
    }

    // YouTube: nothing is uploaded without the channel owner's yes for this
    // exact version (`platforms/youtube/consent.ts`). Every send asks for it at
    // `commitPost`; this catches a post edited after its yes, or scheduled
    // before the rule, and holds it for the owner instead of uploading.
    if (platform === 'youtube' && !hasValidYouTubeConsent(stored as unknown as Record<string, unknown>)) {
      await holdForYouTubeConsent({
        postId,
        workspaceId: String(post.workspaceId ?? ''),
        ownerId: String(post.ownerId ?? ''),
        requestedBy: String(post.ownerId ?? ''),
        deliverAt: new Date(),
        publishNow: true,
        fields: {},
        reason: 'publish_check',
        keepTask: true,
      });
      log.info('publish completed', { event: 'publish_completed', outcome: 'skipped', platform, reason: 'youtube_consent_needed', postId });
      return NextResponse.json({ message: 'Held for the channel owner\'s approval', postId, platform, status: 'held_for_consent' });
    }

    // The same file, approved for this channel on the YouTube page: that upload
    // sends it, so this post does not (`youtube-uploads/store.ts`). An approval
    // reads the posts in its own transaction and refuses a file whose post is
    // already `scheduled`, so between the two one always sees the other.
    if (platform === 'youtube' && (await heldByUpload(String(post.workspaceId ?? ''), String(post.accountId ?? ''), post.content?.mediaUrls))) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: HELD_BY_UPLOAD_MESSAGE,
        actionableAdvice: 'Nothing to do: open YouTube in Antwork to see when it goes up, or cancel it there to publish it from this post.',
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'youtube_already_approved', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    // Empty-text guard, for the platforms that need a body. TikTok's caption
    // is optional and a story shows no text (see `isTextRequired`), so an
    // empty one goes through.
    const postText = post.content?.text?.trim() || '';
    const publishType = publishTypeFor(post.platformMetadata, post.accountId);
    if (!postText && isTextRequired(platform, { publishType, hasMedia: Boolean(post.content?.mediaUrls?.length) })) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: 'Post text is required',
        actionableAdvice: 'Please add text content to your post before publishing.',
      };
      // Permanent, so the doc status moves too. Three of these branches used to
      // write only platformStatus, which left the post at `scheduled` forever:
      // invisible to a failed-posts query AND indistinguishable from a post
      // still waiting for its slot.
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'no_text', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    const workspaceId = post.workspaceId;
    if (!workspaceId) {
      // The post is loaded and `ownerId` is known, so this IS attributable —
      // and the post will never publish. It previously wrote no
      // `platformStatus` and emitted nothing, so it vanished twice over.
      await capturePublishFailure(post, platform, postId, 'no_workspace', {
        retryable: false,
      });
      return NextResponse.json({ error: 'Workspace ID not found in post' }, { status: 404 });
    }

    // Resolve the bound account. Reject if it can't publish to the route's platform.
    const accountId = extractAccountId(post);
    if (!accountId) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `Post has no target account.`,
        actionableAdvice: `Bind the post to a connected ${platform} account before publishing.`,
      };
      // Permanent — see the note on the no-text branch above.
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'no_account', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    const account = await loadAccount(accountId);

    // An account awaiting payment must never publish. `isActive` alone is not
    // enough: `cron/refresh-tokens` can set it back to true after a successful
    // token refresh, which would quietly make an unpaid account publishable.
    //
    // ...unless its owner is comped (unlimited, or at a plan): nothing is
    // ever billed, so a `pending_payment`/`abandoned` left on the account from
    // before the comp is stale, and it blocked the comped owner's own
    // Instagram and YouTube on 2026-10-08. One owner read, only when the
    // account carries one of the two states.
    let unpaid = account?.billingState === 'pending_payment' || account?.billingState === 'abandoned';
    if (unpaid && post.ownerId) {
      const ownerSnap = await adminDb.collection('users').doc(post.ownerId).get();
      if (isComped(ownerSnap.data())) unpaid = false;
    }

    // Paused above the Free/Pro plan's account limit: refused like an unpaid
    // account, with advice that names the plan rather than a payment.
    if (account?.billingState === 'paused') {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `This ${platform} account is paused because your plan includes fewer accounts than you have connected.`,
        actionableAdvice: `Upgrade to Pro, or choose which accounts stay active on the Connections page, then publish or reschedule the post.`,
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'account_paused', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    if (account && unpaid) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `Payment for this ${platform} account was never completed, so it cannot publish yet.`,
        actionableAdvice: `Finish adding the ${platform} account on the Connections page, then publish or reschedule the post.`,
      };
      // Permanent until the user pays, so the doc status moves too.
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'account_unpaid', {
        retryable: false,
        billing_state: account.billingState,
      });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    // The user disconnected the account this post is bound to (or the doc is
    // gone). Split from `account_unhealthy` on 2026-10-13: that branch told
    // them to reconnect and reschedule, which does nothing when they
    // reconnected a DIFFERENT account — the reconnect is a new document and
    // this post still points at the released one. Two scheduled posts failed
    // that way on 2026-10-13 after an X "use a different account" reconnect.
    if (!account || account.billingState === 'released') {
      const replacement = await adminDb
        .collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('platform', '==', platform)
        .where('isActive', '==', true)
        .limit(1)
        .get();
      const replacementName = replacement.empty
        ? null
        : (replacement.docs[0].data().accountName as string | undefined) || null;
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `This post is attached to a ${platform} account that was disconnected, so it was not published.`,
        actionableAdvice: replacementName
          ? `Open the post, switch it to ${replacementName}, and schedule it again.`
          : `Connect a ${platform} account, open the post, choose that account, and schedule it again.`,
      };
      // Permanent: nothing about this account will change on its own.
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'account_disconnected', {
        retryable: false,
        has_replacement: !replacement.empty,
      });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    const accountUsable =
      account &&
      account.workspaceId === workspaceId &&
      account.isActive !== false &&
      account.platform === platform &&
      // Not `=== 'healthy'`. `expiring_soon` means the token works and will
      // need attention later, and refusing on it cost a real post: a LinkedIn
      // publish was rejected on 2026-08-31 with 24.7 days still on the token.
      tokenCanPublish(account.tokenHealthStatus as string | undefined);

    if (!accountUsable) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `${platform} account is missing or needs to be reconnected.`,
        actionableAdvice: `Reconnect the ${platform} account in Settings → Social Connections, then reschedule the post.`,
      };
      // Permanent, so the doc status moves too — see the note on the no-text
      // branch above.
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      // The churn case worth watching: the post was fine, the connection rotted.
      await capturePublishFailure(post, platform, postId, 'account_unhealthy', {
        retryable: false,
        token_health: account?.tokenHealthStatus ?? 'missing',
      });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    // Instagram blocked this account's actions in the last day: hold the post
    // without calling Instagram, since posting while blocked can extend it.
    const hold = platformHold(account);
    if (hold?.kind === 'instagram_action_blocked') {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `Instagram is blocking this account's actions, so Antwork is holding its posts until ${hold.until!.toISOString()}.`,
        actionableAdvice: platformHoldAdvice(hold),
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'platform_hold', {
        retryable: false,
        hold_kind: hold.kind,
        failure_kind: 'wait',
      });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: RECORDED_REFUSAL });
    }

    // Per-account daily cap. After the account checks, so a dead connection
    // still says "reconnect" rather than "too many posts".
    const recent = await countRecentPublishes(accountId);
    if (recent !== null) {
      const ownerSnap = post.ownerId
        ? await adminDb.collection('users').doc(post.ownerId).get()
        : null;
      const tier = capTierFromUser(ownerSnap?.data());
      // A post queued before its cap was lowered keeps the cap it was
      // scheduled under (`LOWERED_DAILY_CAPS`).
      const rawCreatedAt = post.createdAt as unknown;
      const createdAt = rawCreatedAt instanceof Date
        ? rawCreatedAt.getTime()
        : (rawCreatedAt as { toMillis?: () => number } | undefined)?.toMillis?.() ?? null;
      const dailyCap = dailyCapForPost(platform, tier, createdAt);
      if (recent >= dailyCap) {
        const paidCap = dailyCapFor(platform, 'paid');
        const platformError: PlatformError = {
          status: 'failed',
          errorMessage: `This ${platform} account already published ${dailyCap} posts in the last 24 hours, which is the most Antwork sends to one account in a day.`,
          actionableAdvice:
            tier === 'free' && paidCap > dailyCap
              ? `Schedule this post for later, a few hours after your most recent one. Accounts on a paid plan can publish up to ${paidCap} a day.`
              : 'Schedule this post for later, a few hours after your most recent one.',
        };
        // Permanent for this task: retrying in seconds would hit the same
        // count. The user reschedules it, which makes a new task.
        await postRef.update({
          [`platformStatus.${platform}`]: platformError,
          status: 'failed',
          errorMessage: platformError.errorMessage,
          updatedAt: Timestamp.now(),
        });
        await capturePublishFailure(post, platform, postId, 'daily_cap', {
          retryable: false,
          daily_cap: dailyCap,
          cap_tier: tier,
          recent_publishes: recent,
        });
        // 200, not 429: the task did its job, which was to decide. Any non-2xx
        // counts as a failed Cloud Tasks attempt and fires the task-failure
        // alert, which one capped account would do all night.
        return NextResponse.json({
          message: platformError.errorMessage, postId, platform,
          status: 'failed', error: platformError,
        }, { status: 200 });
      }
    }

    // Tag own-domain links, if the workspace asked for it.
    //
    // Here rather than at draft time for two reasons: a draft gets edited after
    // it is written, and a post scheduled before the setting was turned on still
    // gets tagged. It also keeps the ugly URL out of the author's editor.
    //
    // One extra Firestore read per publish. That is the whole cost; the
    // alternative was denormalising the flag onto every post and then having
    // to keep it in step.
    let postToPublish = post;
    // The first comment, if any, posted once the post is live (below), with
    // the same link tagging as the text.
    let firstComment = supportsFirstComment(platform) ? firstCommentFor(post.platformMetadata, post.accountId) : undefined;
    // The workspace owner's plan decides the first comment, as it does comment
    // replies; unread (a failed read below) fails open like `ownerHasComments`.
    let workspaceOwnerId: string | undefined;
    try {
      const wsSnap = await adminDb.collection('workspaces').doc(workspaceId).get();
      const ws = wsSnap.data();
      workspaceOwnerId = typeof ws?.ownerId === 'string' ? ws.ownerId : undefined;
      if (ws?.settings?.tagOutboundLinks && ws?.website) {
        const tagged = tagPostText(post.content?.text ?? '', {
          platform,
          website: ws.website,
          campaignId: post.campaignId,
        });
        if (tagged !== post.content?.text) {
          postToPublish = { ...post, content: { ...post.content, text: tagged } };
        }
        // An X thread's further parts are post text too, so they get the
        // same tagging.
        const parts = threadPartsFor(post.platformMetadata, account.id);
        const taggedParts = parts.map((part) => tagPostText(part, { platform, website: ws.website, campaignId: post.campaignId }));
        if (taggedParts.some((part, i) => part !== parts[i])) {
          const metadata = (postToPublish.platformMetadata ?? {}) as Record<string, Record<string, unknown>>;
          postToPublish = {
            ...postToPublish,
            platformMetadata: { ...metadata, [account.id]: { ...metadata[account.id], threadParts: taggedParts } },
          };
        }
        // Plain-text platforms (Google Business Profile, Pinterest): the text
        // stays as written and the clickable link in the post's settings, the
        // button or the pin's destination, carries the tags instead (#2847).
        const linkSettings = (postToPublish.platformMetadata as Record<string, Record<string, unknown>> | undefined)?.[account.id];
        const taggedSettings = tagLinkSettings(linkSettings, { platform, website: ws.website, campaignId: post.campaignId });
        if (taggedSettings && taggedSettings !== linkSettings) {
          const metadata = (postToPublish.platformMetadata ?? {}) as Record<string, Record<string, unknown>>;
          postToPublish = { ...postToPublish, platformMetadata: { ...metadata, [account.id]: taggedSettings } };
        }
        if (firstComment && linksAreClickableInText(platform)) {
          const taggedComment = tagOwnLinks(firstComment, { platform, website: ws.website, sourceOnly: true });
          if (taggedComment.length <= (firstCommentMax(platform) ?? Infinity)) firstComment = taggedComment;
        }
      }
    } catch (error) {
      // error-reporting: log-only — attribution is never worth a failed publish.
      // An unreadable workspace doc means the post ships exactly as written,
      // which is the same outcome as the setting being off.
      console.warn('[publish] link tagging skipped for %s:', postId, error);
    }

    // YouTube: one of today's uploads from our project's shared allowance,
    // decided now, when it is sent, not when it was scheduled. Past
    // `limit - reserve`, a workspace without a paid plan waits for the reset
    // like an upload YouTube refused for the allowance (#3065), and the hourly
    // cron sends it then, paid workspaces first (#3493). An unreadable plan or
    // count sends it. Before the publish claim, so a held upload has none to
    // give back; a delivery that then finds the claim taken returns its slot.
    let youtubeSlotDay: string | null = null;
    if (platform === 'youtube') {
      const paid = (await workspaceHasPaidPlan(adminDb, workspaceId, workspaceOwnerId)) ?? true;
      const slot = await takeYouTubeUploadSlot(adminDb, paid);
      if (!slot.send) {
        const firstAt = (post.ourSideFailure?.firstAt as unknown as Timestamp | undefined) ?? Timestamp.now();
        // Past its window the cron would not send it, so it stops waiting.
        const waits = withinOurSideWindow('youtube_upload_quota', firstAt.toMillis(), slot.retryAfter.getTime());
        const platformError = waits ? youtubeAllowanceWait(slot.retryAfter) : youtubeAllowanceGaveUp();
        await postRef.update({
          [`platformStatus.${platform}`]: { ...platformError, failedAt: Timestamp.now() },
          status: 'failed',
          errorMessage: platformError.errorMessage,
          ourSideFailure: waits
            ? {
                firstAt,
                attempts: post.ourSideFailure?.attempts ?? 0,
                kind: 'youtube_upload_quota',
                retryAfter: Timestamp.fromDate(slot.retryAfter),
              }
            : FieldValue.delete(),
          updatedAt: Timestamp.now(),
        });
        // `retry_after` makes the failure email read as waiting (#3425).
        await capturePublishFailure(post, platform, postId, 'youtube_upload_reserve', {
          retryable: false,
          failure_kind: 'ours',
          auto_retry: waits,
          retry_after: waits ? slot.retryAfter.toISOString() : null,
        });
        return NextResponse.json({
          message: platformError.errorMessage, postId, platform,
          status: 'failed', error: platformError,
        }, { status: RECORDED_REFUSAL });
      }
      youtubeSlotDay = slot.day;
    }

    // One delivery at a time on the platform (`publish-claim.ts`): another
    // one is already posting this, so this one stops without calling it.
    const claim = await claimPublish(postId, platform, taskRetryCount(request)).catch(async (error: unknown) => {
      // Deleted since it was read: nothing is sent, so its upload slot goes back.
      if (isPostGoneError(error, postId)) await returnYouTubeUploadSlot(adminDb, youtubeSlotDay);
      throw error;
    });
    if (!claim) {
      // This delivery sends nothing, so its upload slot goes back.
      await returnYouTubeUploadSlot(adminDb, youtubeSlotDay);
      if (heldClaimOutcome(taskRetryCount(request), MAX_TASK_ATTEMPTS) === 'retry') {
        // Not 200: a 200 ends the task, and if the holder was killed mid-call
        // nothing would ever run again (#2924). The retry finds the post done,
        // failed, or still held.
        console.log(`[publish] ${postId}/${platform} is already being published by another delivery; retrying later`);
        return NextResponse.json(
          { message: `Platform ${platform} publish already in progress`, postId, platform, status: 'in_progress' },
          { status: 409 },
        );
      }
      // Last attempt, claim still held: the delivery holding it died mid-call.
      // It may or may not have reached the platform, so posting again could
      // make a second copy. The owner checks, then publishes again.
      const name = getPlatformSpecs(platform)?.displayName ?? platform;
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `Publishing to ${name} was interrupted, and Antwork can't tell whether the post went out.`,
        actionableAdvice: `Check your ${name} account. If the post isn't there, publish it again.`,
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        status: 'failed',
        errorMessage: platformError.errorMessage,
        deadLetteredAt: Timestamp.now(),
        deadLetteredTaskName: taskName(request),
        updatedAt: Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'publish_interrupted', { retryable: false });
      return NextResponse.json({ message: platformError.errorMessage, postId, platform, status: 'failed', error: platformError });
    }

    // Publish.
    let result: (PublishResult & { publishId?: string; sentToApp?: boolean; processing?: boolean }) | undefined;
    try {
      result = await publishWithPlatform(platform, account, postToPublish);
    } catch (rawErr) {
      // Nothing went out: a retry may take the platform call again. Unless
      // YouTube has every byte and never said how it ended: then no retry does.
      const isUnknownOutcome = isUploadOutcomeUnknown(rawErr);
      if (isUnknownOutcome) await keepUnknownClaim(postId, platform);
      else await releasePublishClaim(postId, platform);
      // Our own pre-flight refused it before YouTube was called: the upload
      // used none of the allowance.
      if (isPreflightRejection(rawErr)) await returnYouTubeUploadSlot(adminDb, youtubeSlotDay);
      const publishError = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      console.error('Publish error for %s on post %s:', platform, postId, publishError);

      const parsed = parsePlatformError(publishError, platform, account.accountName);
      // Facebook refusing the Page token (`isFacebookPageTokenMismatch`): the
      // first time a one-off, publish again; a second time with no publish or
      // reconnect between (#3659), a reconnect. Set on `parsed`, so the stored
      // advice, the post card and the event's `failure_kind` all say it.
      const isFacebookPageTokenRefusal = platform === 'facebook' && isFacebookPageTokenMismatch(publishError.message);
      const isFacebookPageTokenRepeat = isFacebookPageTokenRefusal && isRepeatedFacebookPageTokenRefusal(account);
      if (isFacebookPageTokenRepeat) parsed.actionableAdvice = FACEBOOK_PAGE_TOKEN_REPEATED_ADVICE;
      const cleaned: PlatformError = {
        status: 'failed',
        errorMessage: parsed.errorMessage,
        actionableAdvice: parsed.actionableAdvice,
      };
      if (parsed.statusCode !== undefined) cleaned.statusCode = parsed.statusCode;

      // NOTE: the doc status write is deferred until after classification —
      // see below. Writing `status: 'failed'` here, as this route used to, made
      // the retry a no-op: the next attempt hit the `post.status !== 'scheduled'`
      // guard, returned 200, and Cloud Tasks stopped. max_attempts = 3 bought
      // exactly one real attempt, and a transient platform 503 killed a
      // scheduled post permanently.
      //
      // Cloud Tasks retries ANY non-2xx for a generic HTTP target, not only
      // 5xx — the 400/410 paths below are non-retried because of the status
      // write, not because of the code.
      const errMsgLower = publishError.message.toLowerCase();
      // Google answers 403 for quota, not 429, so a quota-exhausted upload
      // otherwise satisfies BOTH `isPermanentStatus` and `isAuthError` below
      // and is answered with "reconnect your account" — for an account that is
      // perfectly healthy. The two kinds part company here: the daily
      // allocation resets at midnight Pacific, which no retry inside a
      // 30-second backoff can wait for, so it is permanent like TikTok's
      // 24-hour cap; the short-term rate limit clears in seconds and is
      // exactly what the retry budget exists for.
      const quotaKind = googleQuotaKind(publishError.message);
      const isQuotaDaily = quotaKind === 'daily';
      const isQuotaRate = quotaKind === 'rate';
      // TikTok's `spam_risk_*` codes: the day's posting cap, and a hold on the
      // account (`isTikTokPostingBlocked`). Retries minutes apart get the same
      // answer, so both fail the post on the first attempt.
      const isTikTokRateLimit = platform === 'tiktok' &&
        (errMsgLower.includes('spam_risk') || errMsgLower.includes('too_many_posts') || errMsgLower.includes('too many posts'));
      // A 429 is "too many requests, try again later": the one 4xx a retry
      // exists for. TikTok answered `rate_limit_exceeded` (429) to several
      // posts one user sent within seconds, and the
      // blanket 4xx rule below marked every one failed for good. TikTok's
      // daily cap (`spam_risk_too_many_posts`) stays permanent via
      // `isTikTokRateLimit`, which no retry inside the backoff can outwait.
      // Pinterest sends its spam verdict on a link as 429 (`isPinterestLinkBlocked`):
      // permanent, the user changes the link.
      const isPinterestLink = platform === 'pinterest' && isPinterestLinkBlocked(publishError.message);
      // LinkedIn's daily share limit for unverified members (`isLinkedInShareLimit`)
      // is a 429 too, but retries minutes apart all fail (#3309): permanent for
      // the task, and held for one send 24 hours later instead (#3628,
      // `linkedInShareLimitStep` below).
      const isLinkedInShareCap = platform === 'linkedin' && isLinkedInShareLimit(publishError.message);
      const isRetryLater = parsed.statusCode === 429 && !isTikTokRateLimit && !isPinterestLink && !isLinkedInShareCap;
      const isPermanentStatus =
        parsed.statusCode !== undefined && parsed.statusCode >= 400 && parsed.statusCode < 500 &&
        // A 403 that is really a transient rate limit is not a permanent 4xx.
        !isQuotaRate &&
        !isRetryLater &&
        // A Threads container Threads lost (`isThreadsContainerNotReady`) stays
        // permanent: the publisher already waited and made a fresh one.
        // Nor is an Instagram container still processing (9007 / 2207027,
        // see `isInstagramContainerNotReady`): the next attempt makes a new one.
        !(platform === 'instagram' && isInstagramContainerNotReady(publishError.message)) &&
        // Nor TikTok's per-minute API limit: a minute later (the queue's
        // `min_backoff`) the same post goes through. Its day cap stays final.
        !(platform === 'tiktok' && isTikTokApiRateLimit(publishError.message));
      // Meta's expired session is a 400 that need not say "invalid" ("Error
      // validating access token: Session has expired…"): without it a Facebook
      // video upload read as `platform_rejected`, with no reconnect (#3135).
      const isInvalidToken =
        (errMsgLower.includes('invalid') && (errMsgLower.includes('token') || errMsgLower.includes('refresh'))) ||
        metaExpiredSessionPlatform(platform, publishError.message) !== null;
      const isValidation =
        errMsgLower.includes('validation error') ||
        errMsgLower.includes('image is too small') ||
        errMsgLower.includes('image too small') ||
        (errMsgLower.includes('media') && (errMsgLower.includes('too small') || errMsgLower.includes('invalid format')));
      // A 403 TikTok gives an unaudited client, not about the user's token. Without the
      // exclusion it reads as `token_invalid` and tells them to reconnect.
      const isTikTokUnaudited = platform === 'tiktok' && isTikTokUnauditedClient(publishError.message);
      // Instagram's block on the account (`isInstagramActionBlocked`): a 403
      // that is not about the token. Permanent for this post (no retry, which
      // would extend the block), never a reconnect.
      const isInstagramBlocked = platform === 'instagram' && isInstagramActionBlocked(publishError.message);
      // Our X app's monthly spend cap (`isXSpendCap`): a 403 about our
      // billing, not the token. Permanent until the cap is raised.
      const isXCapped = platform === 'x' && isXSpendCap(publishError.message);
      // X refusing the content (`isXContentRefusal`): a 403 the user fixes in the post, never a reconnect.
      const isXContent = platform === 'x' && isXContentRefusal(publishError.message);
      // X restricting the user's account (`isXAccountRestricted`): a 403 the
      // user clears in X. Not the token (no reconnect, no health flag), and
      // permanent for this attempt: retrying before it is cleared fails the same way.
      const isXRestricted = platform === 'x' && isXAccountRestricted(publishError.message);
      // A Page permission switched off at connect (`isFacebookMissingPagePermission`):
      // a 400, but the fix is a reconnect, and no retry can succeed. The same
      // for a Page the stored token can no longer reach (`isFacebookPageUnreachable`, #3305),
      // and for a Page-token refusal that repeated (#3659, above).
      const isFacebookPermission = platform === 'facebook' &&
        (isFacebookMissingPagePermission(publishError.message) || isFacebookPageUnreachable(publishError.message) ||
          isFacebookPageTokenRepeat);
      // Pinterest refusing our app's access (`isPinterestAppAccessRefused`): a
      // 401/403 a fresh token gets too, so never a reconnect or a health flag,
      // and permanent (a retry gets the same answer).
      const isPinterestAppAccess = platform === 'pinterest' && isPinterestAppAccessRefused(publishError.message);
      // Facebook limiting how often the account posts (`isFacebookActionLimit`,
      // #3557): permanent for this post (a 4xx, and an immediate retry can
      // extend the limit), and never a reconnect, should it come as a 403.
      const isFacebookLimited = platform === 'facebook' && isFacebookActionLimit(publishError.message);
      const isAuthError =
        (parsed.statusCode === 401 || parsed.statusCode === 403) &&
        !isFacebookLimited && !isValidation && !isTikTokRateLimit && !isTikTokUnaudited && !isInstagramBlocked && !isXCapped && quotaKind === null && !isXContent && !isXRestricted && !isPinterestAppAccess;
      const isSandboxTokenMismatch =
        errMsgLower.includes('sandbox-compatible') || errMsgLower.includes('authorization grant is invalid');
      // Our own pre-flight refusal (e.g. video too long). Deterministic: it
      // cannot succeed on retry, so it is permanent, not transient. Brand
      // check, not `instanceof` — see `isPreflightRejection`.
      const isPreflight = isPreflightRejection(publishError);

      const isPermanent =
        isUnknownOutcome || isInvalidToken || isAuthError || isSandboxTokenMismatch || isFacebookPermission ||
        isPermanentStatus || isValidation || isTikTokRateLimit || isPreflight || isXContent || isXRestricted || isPinterestLink ||
        isPinterestAppAccess || isQuotaDaily || isLinkedInShareCap || isFacebookLimited;

      // Retrying is only worth anything while attempts remain. On the last one
      // there is nothing left to wait for, so the post is marked failed and the
      // user sees a real error rather than a post stuck at `scheduled`.
      const attempt = taskRetryCount(request);
      const outOfAttempts = attempt >= MAX_TASK_ATTEMPTS - 1;
      const giveUp = isPermanent || outOfAttempts;
      // LinkedIn's daily share limit (#3628): the first refusal holds the post
      // and the hourly cron sends it again once, 24 hours later; a refusal of
      // a post already held is final.
      const shareLimitStep = isLinkedInShareCap ? linkedInShareLimitStep(platform, parsed, post.ourSideFailure) : null;
      // Ours and clears once we fix it (our X spend cap): the hourly cron
      // retries it for the owner. Any other final failure drops the mark, so a
      // post that later fails for its own reasons is never auto-retried.
      const firstOurSideAt = (post.ourSideFailure?.firstAt as unknown as Timestamp | undefined) ?? Timestamp.now();
      // A YouTube upload whose next reset falls past its window: the cron would
      // not send it, so it stops waiting, like one held for the paid reserve.
      const quotaKindOfPost = ourSideFailureKind(platform, parsed);
      const quotaWaitOver =
        quotaKindOfPost !== null &&
        !withinOurSideWindow(quotaKindOfPost, firstOurSideAt.toMillis(), ourSideRetryAfter(quotaKindOfPost, new Date())!.getTime());
      const autoRetry = giveUp && !quotaWaitOver && (isRecoverableOnOurSide(platform, parsed) || shareLimitStep === 'hold');
      // Some our-side failures wait for a reset rather than the next cron run:
      // a YouTube upload refused by our project's daily allowance retries after
      // midnight Pacific, when the allowance is back (#3065).
      const ourSideKind = shareLimitStep === 'hold' ? 'linkedin_share_limit' : autoRetry ? ourSideFailureKind(platform, parsed) : null;
      const retryAfter = ourSideRetryAfter(ourSideKind, new Date());
      // The same words, with the time it goes out, as an upload held for the
      // paid reserve; YouTube's own message stays as the technical detail.
      if (ourSideKind === 'youtube_upload_quota' && retryAfter) {
        cleaned.actionableAdvice = youtubeAllowanceWait(retryAfter).actionableAdvice;
      } else if (giveUp && quotaWaitOver) {
        cleaned.actionableAdvice = youtubeAllowanceGaveUp().actionableAdvice;
      }
      // A held LinkedIn post says when it goes out; a second refusal says no
      // further send is coming. LinkedIn's own message stays as the detail.
      if (ourSideKind === 'linkedin_share_limit' && retryAfter) {
        cleaned.actionableAdvice = linkedInShareLimitWaitAdvice(retryAfter);
      } else if (shareLimitStep === 'final') {
        cleaned.actionableAdvice = LINKEDIN_SHARE_LIMIT_RETRIED_ADVICE;
      }

      // False when the post was deleted during the call. What the refusal says
      // about the account is still recorded below; the post has nothing left
      // to report or retry.
      const recorded = await savedUnlessDeleted(postId, postRef.update({
        // `failedAt`: when, for the retry hold on a YouTube channel's upload
        // limit (`youtubeUploadLimitHold`), which counts 24 hours from it.
        [`platformStatus.${platform}`]: { ...cleaned, failedAt: Timestamp.now() },
        errorMessage: cleaned.errorMessage,
        // Left at `scheduled` between attempts on purpose, so the retry can
        // actually run. If every attempt fails at the transport layer the post
        // stays scheduled and is caught by the stuck-scheduled detector in the
        // health-check cron — the two changes rely on each other.
        ...(giveUp ? { status: 'failed' as const } : {}),
        // The dead-letter record. Cloud Tasks has no dead-letter queue, so when
        // the attempts are gone this stamp is the only thing that says the post
        // died here rather than merely failing once. Only written when the
        // attempts are actually exhausted: a permanent error on attempt one is
        // a failure, not a dead letter, and conflating them would make every
        // rejected post look like a transport problem.
        ...(autoRetry
          ? {
              ourSideFailure: {
                firstAt: firstOurSideAt,
                attempts: post.ourSideFailure?.attempts ?? 0,
                ...(ourSideKind ? { kind: ourSideKind } : {}),
                ...(retryAfter ? { retryAfter: Timestamp.fromDate(retryAfter) } : {}),
              },
            }
          : giveUp && post.ourSideFailure
            ? { ourSideFailure: FieldValue.delete() }
            : {}),
        ...(outOfAttempts
          ? {
              deadLetteredAt: Timestamp.now(),
              deadLetteredTaskName: taskName(request),
            }
          : {}),
        updatedAt: Timestamp.now(),
      }));

      const reconnectRequired = (isInvalidToken && !isXContent && !isXRestricted) || isAuthError || isSandboxTokenMismatch || isFacebookPermission;

      // A hold on the account, not this post (`platform-hold.ts`): marked on
      // the account so the banner, MCP and the next post all say so.
      const holdKind = platformHoldKindFor(platform, publishError.message);
      if (holdKind) {
        try {
          await adminDb.collection('social_accounts').doc(account.id).update({
            [PLATFORM_HOLD_FIELDS[holdKind]]: Timestamp.now(),
          });
        } catch (holdError) {
          // error-reporting: log-only — a courtesy mark; this post's failure is recorded below.
          console.warn(`[publish] could not mark hold on account ${account.id}:`, holdError);
        }
      }

      // Facebook refusing the Page token: marked on the account, so the next
      // refusal with no publish in between is known to be a repeat (#3659).
      if (isFacebookPageTokenRefusal) {
        try {
          await adminDb.collection('social_accounts').doc(account.id).update({
            facebookPageTokenRefusedAt: Timestamp.now(),
          });
        } catch (markError) {
          // error-reporting: log-only — without the mark the next refusal reads as a first one; this failure is recorded below.
          console.warn(`[publish] could not mark Page token refusal on account ${account.id}:`, markError);
        }
      }

      // A person Instagram would not tag (`isInstagramUntaggableUser`): held on
      // the account, so the next post tagging them is refused at draft and
      // schedule time instead of failing here again.
      if (platform === 'instagram' && isInstagramUntaggableUser(publishError.message)) {
        await recordUntaggableUsernames(account.id, refusedUsernames(post.content?.userTags, publishError.message));
      }

      // A link Pinterest blocked as spam (`isPinterestLinkBlocked`): held on the
      // account, so the next pin with it is refused at draft and schedule time
      // instead of failing here again (prd 2026-11-16, five pins in a row).
      if (isPinterestLink) {
        const link = pinLink(post.platformMetadata, account.id);
        if (link) await recordBlockedLink(account.id, link);
      }

      // X holding the account to 280 while its stored tier says subscriber
      // (`isXLongPostRefused`, #3415): marked on the account, so the next long
      // post is refused at draft and schedule time instead of failing here again.
      if (platform === 'x' && isXLongPostRefused(publishError.message)) {
        await recordXLongPostRefused(account.id);
      }

      // Our X spend cap: every X post fails until it is raised in the X
      // Developer Console, and X's API exposes the balance but not the cap.
      // Logged for the `x_spend_cap_reached` alert, which mails the admin at
      // the first one, so the failures are never unseen.
      // Our YouTube project's uploads per day: every YouTube upload fails until
      // midnight Pacific. The posts wait for the reset (`retryAfter`); this line
      // is the count to watch against the project's quota (#3065).
      if (ourSideKind === 'youtube_upload_quota') {
        log.warn('YouTube project upload quota reached', {
          event: 'youtube_upload_quota_reached',
          scope: 'publish.youtube',
          postId,
          workspaceId: post.workspaceId,
          retryAfter: retryAfter?.toISOString() ?? null,
        });
      }

      if (isXCapped) {
        log.error('X spend cap or credits exhausted', {
          event: 'x_spend_cap_reached',
          scope: 'publish.x',
          postId,
          workspaceId: post.workspaceId,
        });
      }

      // A token the platform has plainly killed is a dead connection, so say so
      // on the account, not just on this post. Without it the account kept
      // reading `healthy`: the web app showed no reconnect prompt, the MCP told
      // the model the account was fine, and every other post scheduled on it
      // failed the same way until the 03:00 health check noticed (2026-10-07,
      // an Instagram session invalidated minutes before a publish).
      //
      // Narrower than `reconnectRequired` on purpose: a 403 can be a missing
      // scope or a page role, and flagging blocks every later publish on the
      // account. The health check re-probes and clears a wrong flag either way.
      // The one 403 that is flagged: Facebook saying the app no longer holds
      // the Page's permissions (#200, "must be granted before impersonating").
      // It fails every post on that Page until a reconnect re-grants it; on
      // 2026-11-17 a Page dropped from a later consent stayed `healthy`, so the
      // next scheduled post failed the same way, with no reconnect prompt.
      if (isInvalidToken || (parsed.statusCode === 401 && !isPinterestAppAccess) || isFacebookPermission) {
        try {
          await adminDb.collection('social_accounts').doc(account.id).update({
            tokenHealthStatus: 'needs_reconnection',
            lastHealthCheckAt: Timestamp.now(),
          });
          if (account.tokenHealthStatus !== 'needs_reconnection') {
            await emitAccountEvent('account.needs_reconnect', account.id, account.workspaceId);
          }
        } catch (flagError) {
          // error-reporting: log-only — the flag is a courtesy; the health
          // check sets it at 03:00 anyway, and the publish failure is already
          // recorded below.
          console.warn(`[publish] could not flag account ${account.id} for reconnection:`, flagError);
        }
      }

      // `statusCode` is the failure's class (it picks the event's `reason`
      // and is reported as `response_status`); `answerStatus`, further down, is
      // what the task is answered with.
      let statusCode: number;
      if (reconnectRequired) {
        statusCode = 410; // reconnect required
      } else if (isUnknownOutcome || isPermanentStatus || isValidation || isTikTokRateLimit || isPreflight || isQuotaDaily) {
        statusCode = 400;
      } else {
        // Non-2xx so Cloud Tasks retries. Still 500 on the final attempt: the
        // task genuinely did fail, and saying so is what feeds the Cloud Tasks
        // attempt-failure metric.
        statusCode = 500;
      }

      // File an $exception ONLY for a failure this codebase has no branch for.
      //
      // The 92 catches across `src/lib/platforms/` are deliberately left alone:
      // every publish failure already funnels through here, so this is the one
      // place that needs to decide. A recognised failure (expired token, rate
      // limit, duplicate, media too large) is a real-world outcome — it needs
      // the `post_publish_failed` dashboard below, not a pull request. A
      // platform being down (retryable 5xx) is not our defect either.
      //
      // What is left is "the platform refused and we do not know why", whose
      // fix is a new branch in `error-parser.ts` or a bug in the publisher.
      // That is small, scoped and reviewable — which is exactly what should
      // reach an issue tracker.
      const unclassified =
        !wasRecognised(parsed) && !(statusCode === 500 && (parsed.statusCode ?? 0) >= 500);
      if (unclassified) {
        await reportServerError(publishError, 'publish.unclassified', {
          distinctId: post.ownerId,
          // Per (platform, unclassified). No postId, no userId, no message —
          // everyone hitting the same broken LinkedIn path lands in one issue
          // that accumulates, with the ids readable in properties.
          $exception_fingerprint: `publish:${platform}:unclassified`,
          platform,
          postId,
          workspaceId: post.workspaceId,
          statusCode: parsed.statusCode ?? null,
        });
      }

      if (!recorded) return skipDeletedPost(platform, postId, attempt);

      // `retryable` separates "this post is dead" from "this attempt failed",
      // and it keys off giveUp rather than the status code: the final attempt
      // still answers 500 (the task really did fail) but nothing will try
      // again, so reporting it as retryable would be a lie. `attempt` makes a
      // run of attempts visible as one post rather than separate failures.
      // Stopped by us, TikTok not asked: `platform_rejected` counts its refusals.
      const isPendingShareHold = isTikTokPendingShareHold(publishError);
      await capturePublishFailure(
        post,
        platform,
        postId,
        isUnknownOutcome ? 'publish_interrupted' :
        isPendingShareHold ? 'platform_hold' :
        statusCode === 500 ? 'transient' : reconnectRequired ? 'token_invalid' : 'platform_rejected',
        {
          ...(isPendingShareHold ? { hold_kind: 'tiktok_pending_videos' } : {}),
          retryable: !giveUp,
          attempt: attempt + 1,
          max_attempts: MAX_TASK_ATTEMPTS,
          status_code: parsed.statusCode ?? null,
          response_status: statusCode,
          // What the platform said, cleaned and clipped. Without it the
          // dashboard could count Instagram rejections and name none of
          // them; the post document is the
          // only other place it lives. A product-event property, not an
          // $exception fingerprint, so a message here costs nothing.
          platform_error: parsed.errorMessage ? parsed.errorMessage.slice(0, 160) : null,
          // What a Google API said it refused (`google-error.ts`), whole, so
          // a 400 names its field however long the sentence is (#3611).
          ...googleErrorEventFields(publishError.message),
          // What lies under a bare `fetch failed`: the error code, the host or
          // addresses tried, and the instance's uptime (#3617). Nothing on a
          // failure that got an HTTP answer.
          ...networkCauseFields(publishError),
          recognised: wasRecognised(parsed),
          // What the owner has to do (`failureKind`), finer than `reason`:
          // the failure email words an `ours` failure as ours, which
          // `platform_rejected` cannot say. `auto_retry`: the cron will retry it.
          failure_kind: failureKind(platform, parsed),
          auto_retry: autoRetry,
          // When the cron will try it again, for a failure that waits on a reset.
          retry_after: retryAfter ? retryAfter.toISOString() : null,
          // Held for LinkedIn's share limit (#3628), so the failure email names
          // it: a boolean, as the email's Liquid cannot hold a quoted string
          // in its escaped heading.
          share_limit_hold: ourSideKind === 'linkedin_share_limit',
          // A LinkedIn post refused again after its held send: final.
          share_limit_retried: shareLimitStep === 'final',
        },
      );

      // A refusal that no retry can change is finished business: the post is
      // marked failed and reported above. An attempt worth retrying, and the
      // last attempt of a transient failure, keep their non-2xx.
      const answerStatus = isPermanent ? RECORDED_REFUSAL : statusCode;
      return NextResponse.json({
        message: `Failed to publish to ${platform}`, postId, platform,
        status: 'failed', error: cleaned,
      }, { status: answerStatus });
    }

    // TikTok's inbox flow (`sendToApp`): the video is in the creator's TikTok
    // app, not posted. Recorded as waiting there, never as published: no
    // `publishedAt`, no first comment, no metrics reads, no `post_published`
    // (so no published email, webhook or Slack message), and nothing that
    // counts published posts or `success` counts it.
    if (result?.sentToApp && result.publishId) {
      const sent: PlatformSentToApp = { status: 'sent_to_app', publishId: result.publishId };
      const recorded = await savedUnlessDeleted(postId, postRef.update({
        [`platformStatus.${platform}`]: sent,
        status: 'waiting_in_app',
        sentToAppAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
        ...(post.ourSideFailure ? { ourSideFailure: FieldValue.delete() } : {}),
      }));
      if (!recorded) return publishedDeletedPost(platform, postId, taskRetryCount(request), result);
      const scheduledAtMs = toMillis(post.scheduledFor);
      await captureServer(post.ownerId, EVENTS.TIKTOK_SENT_TO_APP, {
        platform,
        post_id: postId,
        workspace_id: workspaceId,
        created_via: post.createdVia ?? 'unknown',
        trigger: post.publishTrigger ?? 'scheduled',
        retry_surface: retrySurfaceOf(post),
        lateness_seconds: scheduledAtMs ? Math.round((Date.now() - scheduledAtMs) / 1000) : null,
      });
      return NextResponse.json({
        message: TIKTOK_SEND_TO_APP.nextStep,
        postId, platform, status: 'sent_to_app',
        publishId: result.publishId,
      });
    }

    // Success — write a flat platformStatus. No more accountResults nesting:
    // single-account posts have exactly one account result.
    const success: PlatformSuccess = {
      status: 'success',
      ...(result?.postId !== undefined && { postId: result.postId }),
      ...(result?.publishedUrl !== undefined && { publishedUrl: result.publishedUrl }),
      ...(result?.publishId !== undefined && { publishId: result.publishId }),
      // A public TikTok video TikTok has not made public yet (`isTikTokProcessing`).
      ...(result?.processing === true && { processing: true }),
      // An X thread's replies, and where it stopped if it did. The post is
      // published either way: its first part is live.
      ...(result?.thread !== undefined && { thread: result.thread }),
    };

    // False when the post was deleted during the call: it is live all the same.
    const recorded = await savedUnlessDeleted(postId, postRef.update({
      [`platformStatus.${platform}`]: success,
      status: 'published',
      publishedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      // Done waiting on us. A mark left behind kept its place in the hourly
      // retry's oldest-first batch for days, so a day of uploads held for the
      // YouTube reserve could crowd out the ones still waiting (#3493).
      ...(post.ourSideFailure ? { ourSideFailure: FieldValue.delete() } : {}),
    }));

    // It published, so whatever held the account is over.
    if (
      account.instagramCheckpointAt ||
      account.instagramActionBlockedAt ||
      account.instagramRestrictedAt ||
      account.xRestrictedAt ||
      account.pinterestAppAccessRefusedAt ||
      account.facebookPageTokenRefusedAt
    ) {
      try {
        await adminDb.collection('social_accounts').doc(account.id).update({
          instagramCheckpointAt: FieldValue.delete(),
          instagramActionBlockedAt: FieldValue.delete(),
          instagramRestrictedAt: FieldValue.delete(),
          xRestrictedAt: FieldValue.delete(),
          pinterestAppAccessRefusedAt: FieldValue.delete(),
          // A Page-token refusal before this is no longer the last word (#3659).
          facebookPageTokenRefusedAt: FieldValue.delete(),
        });
      } catch (clearError) {
        // error-reporting: log-only — a stale mark only keeps a notice up until the next success.
        console.warn(`[publish] could not clear hold on account ${account.id}:`, clearError);
      }
    }

    // The account's kept drafting read (X, a week) predates this post: drop it,
    // so the next fetch_platform_posts / get_post_context includes it.
    if (post.accountId) await dropDraftPostsCache(post.accountId, platform);

    // Everything below adds to a post its owner has removed: a first comment,
    // metrics reads, the published email.
    if (!recorded) return publishedDeletedPost(platform, postId, taskRetryCount(request), result);

    // The first comment. After the status write on purpose: the post is
    // published whatever happens here, and a re-fired task stops at
    // `alreadySuccess` rather than publishing again for a comment.
    let firstCommentOutcome: FirstCommentOutcome | null = null;
    if (firstComment) {
      firstCommentOutcome = !(await ownerHasComments(workspaceOwnerId))
        ? { status: 'skipped', reason: 'paid_plan', message: FIRST_COMMENT_PAID_PLAN_MESSAGE }
        : await postFirstComment({
            platform,
            account,
            platformPostId: result?.postId,
            text: firstComment,
            publishType: post.accountId
              ? (post.platformMetadata as Record<string, Record<string, unknown>> | undefined)?.[post.accountId]?.publishType
              : undefined,
          });
      try {
        await postRef.update({
          firstCommentStatus: { ...firstCommentOutcome, at: Timestamp.now() },
          updatedAt: Timestamp.now(),
        });
      } catch (error) {
        // error-reporting: log-only — the comment is already on the network (or
        // refused); losing the record of it costs a status line, not a post.
        console.warn('[publish] could not record the first comment outcome for %s:', postId, error);
      }
      if (firstCommentOutcome.status === 'failed') {
        await captureServer(post.ownerId, EVENTS.FIRST_COMMENT_FAILED, {
          platform,
          post_id: postId,
          workspace_id: workspaceId,
          reason: firstCommentOutcome.reason,
          created_via: post.createdVia ?? 'unknown',
        });
      }
    }

    // First numbers 15 minutes from now, then at 1 and 3 hours, instead of
    // whenever the 6-hourly refresh next runs. Never throws.
    await queueEarlyReads(postId, platform);

    // Pre-fill the account's next post with this one's board / channel settings.
    await rememberPostDefaults(
      post.accountId,
      platform,
      post.accountId
        ? (post.platformMetadata as Record<string, Record<string, unknown>> | undefined)?.[post.accountId]
        : null,
    );

    // The real one. Everything that reaches here actually went out to a
    // platform, including posts scheduled days ago and posts drafted by an LLM
    // — neither of which any browser-side emitter could ever have seen.
    const scheduledForMs = toMillis(post.scheduledFor);
    const publishedTotal = await countPublishedPosts(post.ownerId);
    await captureServer(
      post.ownerId,
      EVENTS.POST_PUBLISHED,
      {
        platform,
        // The "went quiet" email opens a new post for this account.
        account_id: post.accountId ?? null,
        post_id: postId,
        workspace_id: workspaceId,
        created_via: post.createdVia ?? 'unknown',
        trigger: post.publishTrigger ?? 'scheduled',
        retry_surface: retrySurfaceOf(post),
        has_media: (post.content?.mediaUrls?.length ?? 0) > 0,
        // 1 for a single post; the posts in an X thread chain otherwise.
        thread_parts: result?.thread?.total ?? 1,
        // The live post, so the first-post email can link straight to it.
        published_url: result?.publishedUrl ?? null,
        // Also on the event, not only `$set` on the person: a workflow trigger
        // filters on it ("went quiet" starts from the second publish, #3627).
        posts_published_total: publishedTotal,
        // posted | skipped | failed, or null when the post had no first comment.
        first_comment: firstCommentOutcome?.status ?? null,
        // How far past its slot the post actually went out. A slow drift here is
        // invisible in the UI and is exactly the kind of thing users notice first.
        lateness_seconds: scheduledForMs ? Math.round((Date.now() - scheduledForMs) / 1000) : null,
      },
      {
        set: {
          // Stall detection reads this. "Was publishing, then stopped" is the
          // churn signal worth acting on, and it is a property of the person
          // rather than of any one post.
          last_published_at: new Date().toISOString(),
          ...(publishedTotal !== null ? { posts_published_total: publishedTotal } : {}),
        },
      }
    );

    // A chain that stopped partway. Counted, never filed as an $exception:
    // the post is live and the refusal is the platform's.
    if (result?.thread?.failedPart !== undefined) {
      await captureServer(post.ownerId, EVENTS.THREAD_CHAIN_INCOMPLETE, {
        platform,
        post_id: postId,
        workspace_id: workspaceId,
        total_parts: result.thread.total,
        posted_parts: result.thread.replyIds.length + 1,
        failed_part: result.thread.failedPart,
        status_code: parsePlatformError(new Error(result.thread.errorMessage ?? ''), platform).statusCode ?? null,
      });
    }

    await emitPostEvent('post.published', postId, workspaceId);

    return NextResponse.json({
      message: `Successfully published to ${platform}`,
      postId, platform, status: 'success',
      publishedPostId: result?.postId,
      publishedUrl: result?.publishedUrl,
    });
  } catch (outerError) {
    // The post was deleted between the read above and a write that came before
    // the platform call (a refusal, a consent hold). The writes after the call
    // answer for themselves, so nothing went out here.
    if (failedPostId && isPostGoneError(outerError, failedPostId)) {
      return skipDeletedPost(params.platform, failedPostId, taskRetryCount(request));
    }
    // Includes the worst case in this route: a publish that SUCCEEDED and then
    // failed its status write. The post is live on the platform and nothing
    // here records it, so the only trace is this report.
    await reportServerError(outerError, 'api.publish_post', {
      platform: params.platform,
      postId: failedPostId,
    });
    // `reportServerError` files the exception, but the publish-failure metric is
    // built on `publish_completed` and never saw this branch — so the one
    // failure class nobody anticipated was also the one missing from the
    // publishing metric. `unexpected` was declared for exactly this and had
    // never been passed.
    // `retryable: false` on the last attempt, the one the metric counts: it
    // skips attempts Cloud Tasks will retry, so a post counts once.
    captureUnattributableFailure(params.platform, failedPostId, 'unexpected', {
      retryable: taskRetryCount(request) < MAX_TASK_ATTEMPTS - 1,
      attempt: taskRetryCount(request) + 1,
      max_attempts: MAX_TASK_ATTEMPTS,
    });
    return NextResponse.json(
      {
        error: 'Internal server error',
        details: outerError instanceof Error ? outerError.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}
