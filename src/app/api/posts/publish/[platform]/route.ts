import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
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
} from '@/lib/platforms';

const adminDb = getAdminDb();

const SUPPORTED_PLATFORMS = [
  'linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest',
] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

function verifyCloudTasksRequest(): boolean {
  const h = headers();
  return !!(h.get('X-CloudTasks-TaskName') && h.get('X-CloudTasks-QueueName'));
}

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
export async function POST(
  request: NextRequest,
  { params }: { params: { platform: string } },
) {
  try {
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 },
      );
    }

    const { postId } = await request.json();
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
      return NextResponse.json({
        message: platformError.errorMessage, postId, platform,
        status: 'failed', error: platformError,
      }, { status: 400 });
    }

    const workspaceId = post.workspaceId;
    if (!workspaceId) {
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

    return NextResponse.json({
      message: `Successfully published to ${platform}`,
      postId, platform, status: 'success',
      publishedPostId: result?.postId,
      publishedUrl: result?.publishedUrl,
    });
  } catch (outerError) {
    console.error(`Unexpected error publishing to ${params.platform}:`, outerError);
    return NextResponse.json(
      {
        error: 'Internal server error',
        details: outerError instanceof Error ? outerError.message : 'Unknown error',
      },
      { status: 500 },
    );
  }
}
