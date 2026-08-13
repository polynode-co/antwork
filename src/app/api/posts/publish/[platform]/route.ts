import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import type { ScheduledPost, SocialAccount, PlatformError, PlatformSuccess } from '@/types/database';
import {
  publishToLinkedIn,
  publishToX,
  publishToYouTube,
  publishToThreads,
  publishToFacebook,
  publishToInstagram,
  publishToTikTok,
  publishToPinterest,
  parsePlatformError,
  wasRecognised,
} from '@/lib/platforms';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { reportServerError } from '@/lib/server-error-reporting';

const adminDb = getAdminDb();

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
  | 'platform_rejected'
  | 'transient'
  // Reached its slot already marked failed — dead on arrival, usually because
  // the Cloud Task write failed back in posts/create.
  | 'already_failed'
  // Loaded but unpublishable: no workspace binding.
  | 'no_workspace'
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
  await captureServer(post.ownerId, EVENTS.POST_PUBLISH_FAILED, {
    platform,
    post_id: postId,
    workspace_id: post.workspaceId,
    reason,
    created_via: post.createdVia ?? 'unknown',
    trigger: post.publishTrigger ?? 'scheduled',
    ...extra,
  });
}

const SUPPORTED_PLATFORMS = [
  'linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest',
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

async function publishWithPlatform(
  platform: SupportedPlatform,
  account: SocialAccount,
  post: ScheduledPost,
): Promise<{ postId?: string; publishedUrl?: string } | undefined> {
  switch (platform) {
    case 'linkedin':  return publishToLinkedIn(account, post);
    case 'x':         return publishToX(account, post);
    case 'youtube':   return publishToYouTube(account, post);
    case 'threads':   return publishToThreads(account, post);
    case 'facebook':  return publishToFacebook(account, post);
    case 'instagram': return publishToInstagram(account, post);
    case 'tiktok':    return publishToTikTok(account, post);
    case 'pinterest': return publishToPinterest(account, post);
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
export async function POST(request: NextRequest, props: { params: Promise<{ platform: string }> }) {
  const params = await props.params;
  // Hoisted so the outer catch can name the post. Without it, an unexpected
  // failure was `console.error` only — not even reported to Error Tracking —
  // and there was no way to find which post died.
  let failedPostId: string | undefined;
  try {
    if (!(await verifyGoogleOidcRequest())) {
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
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }
    const post = postSnap.data() as ScheduledPost;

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
      if (post.status === 'failed') {
        await capturePublishFailure(post, platform, postId, 'already_failed', {
          retryable: false,
        });
      }
      return NextResponse.json(
        { message: 'Post is not in scheduled state', status: post.status },
        { status: 200 },
      );
    }

    // Empty-text guard — every platform requires text.
    const postText = post.content?.text?.trim() || '';
    if (!postText) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: 'Post text is required',
        actionableAdvice: 'Please add text content to your post before publishing.',
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        updatedAt: admin.firestore.Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'no_text', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: 400 });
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
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        updatedAt: admin.firestore.Timestamp.now(),
      });
      await capturePublishFailure(post, platform, postId, 'no_account', { retryable: false });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: 410 });
    }

    const account = await loadAccount(accountId);
    const accountUsable =
      account &&
      account.workspaceId === workspaceId &&
      account.isActive !== false &&
      account.platform === platform &&
      ((account.tokenHealthStatus as string | undefined) || 'healthy') === 'healthy';

    if (!accountUsable) {
      const platformError: PlatformError = {
        status: 'failed',
        errorMessage: `${platform} account is missing or needs to be reconnected.`,
        actionableAdvice: `Reconnect the ${platform} account in Settings → Social Connections, then reschedule the post.`,
      };
      await postRef.update({
        [`platformStatus.${platform}`]: platformError,
        updatedAt: admin.firestore.Timestamp.now(),
      });
      // The churn case worth watching: the post was fine, the connection rotted.
      await capturePublishFailure(post, platform, postId, 'account_unhealthy', {
        retryable: false,
        token_health: account?.tokenHealthStatus ?? 'missing',
      });
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: 410 });
    }

    // Publish.
    let result: { postId?: string; publishedUrl?: string } | undefined;
    try {
      result = await publishWithPlatform(platform, account, post);
    } catch (rawErr) {
      const publishError = rawErr instanceof Error ? rawErr : new Error(String(rawErr));
      console.error(`Publish error for ${platform} on post ${postId}:`, publishError);

      const parsed = parsePlatformError(publishError, platform, account.accountName);
      const cleaned: PlatformError = {
        status: 'failed',
        errorMessage: parsed.errorMessage,
        actionableAdvice: parsed.actionableAdvice,
      };
      if (parsed.statusCode !== undefined) cleaned.statusCode = parsed.statusCode;

      await postRef.update({
        [`platformStatus.${platform}`]: cleaned,
        status: 'failed',
        errorMessage: cleaned.errorMessage,
        updatedAt: admin.firestore.Timestamp.now(),
      });

      // Cloud Tasks retry semantics: 4xx = no retry, 5xx = retry.
      const errMsgLower = publishError.message.toLowerCase();
      const isPermanentStatus =
        parsed.statusCode !== undefined && parsed.statusCode >= 400 && parsed.statusCode < 500;
      const isInvalidToken =
        errMsgLower.includes('invalid') && (errMsgLower.includes('token') || errMsgLower.includes('refresh'));
      const isValidation =
        errMsgLower.includes('validation error') ||
        errMsgLower.includes('image is too small') ||
        errMsgLower.includes('image too small') ||
        (errMsgLower.includes('media') && (errMsgLower.includes('too small') || errMsgLower.includes('invalid format')));
      const isTikTokRateLimit = platform === 'tiktok' &&
        (errMsgLower.includes('spam_risk') || errMsgLower.includes('too_many_posts') || errMsgLower.includes('too many posts'));
      const isAuthError = (parsed.statusCode === 401 || parsed.statusCode === 403) && !isValidation && !isTikTokRateLimit;
      const isSandboxTokenMismatch =
        errMsgLower.includes('sandbox-compatible') || errMsgLower.includes('authorization grant is invalid');

      let statusCode: number;
      if (isInvalidToken || isAuthError || isSandboxTokenMismatch) {
        statusCode = 410; // reconnect required
      } else if (isPermanentStatus || isValidation || isTikTokRateLimit) {
        statusCode = 400;
      } else {
        statusCode = 500; // retryable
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

      // 500 means Cloud Tasks will try again, so this is not necessarily a
      // terminal failure for the post — `retryable` is what separates "this
      // post is dead" from "this attempt failed".
      await capturePublishFailure(
        post,
        platform,
        postId,
        statusCode === 500 ? 'transient' : 'platform_rejected',
        {
          retryable: statusCode === 500,
          status_code: parsed.statusCode ?? null,
          response_status: statusCode,
        },
      );

      return NextResponse.json({
        message: `Failed to publish to ${platform}`, postId, platform,
        status: 'failed', error: cleaned,
      }, { status: statusCode });
    }

    // Success — write a flat platformStatus. No more accountResults nesting:
    // single-account posts have exactly one account result.
    const success: PlatformSuccess = {
      status: 'success',
      ...(result?.postId !== undefined && { postId: result.postId }),
      ...(result?.publishedUrl !== undefined && { publishedUrl: result.publishedUrl }),
    };

    await postRef.update({
      [`platformStatus.${platform}`]: success,
      status: 'published',
      publishedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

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
        post_id: postId,
        workspace_id: workspaceId,
        created_via: post.createdVia ?? 'unknown',
        trigger: post.publishTrigger ?? 'scheduled',
        has_media: (post.content?.mediaUrls?.length ?? 0) > 0,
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

    return NextResponse.json({
      message: `Successfully published to ${platform}`,
      postId, platform, status: 'success',
      publishedPostId: result?.postId,
      publishedUrl: result?.publishedUrl,
    });
  } catch (outerError) {
    // Includes the worst case in this route: a publish that SUCCEEDED and then
    // failed its status write. The post is live on the platform and nothing
    // here records it, so the only trace is this report.
    await reportServerError(outerError, 'api.publish_post', {
      platform: params.platform,
      postId: failedPostId,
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
