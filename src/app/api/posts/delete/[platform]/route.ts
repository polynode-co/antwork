import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import type { ScheduledPost, SocialAccount, PlatformSuccess } from '@/types/database';
import {
  deleteFromLinkedIn,
  deleteFromX,
  deleteFromYouTube,
  deleteFromThreads,
  deleteFromFacebook,
  deleteFromInstagram,
  deleteFromTikTok,
  deleteFromPinterest,
  deleteFromBluesky,
  deleteFromDiscord,
  deleteFromMastodon,
  deleteFromTelegram,
  deleteFromGoogleBusiness,
  deleteFromSlack,
} from '@/lib/platforms';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

const SUPPORTED_PLATFORMS = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest', 'bluesky', 'discord', 'mastodon', 'telegram', 'google_business', 'slack'] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

function isPlatformSuccess(value: unknown): value is PlatformSuccess {
  return !!(value && typeof value === 'object' && 'status' in value && (value as { status: string }).status === 'success');
}

/**
 * Cloud Tasks handler: delete a post from a single social platform.
 * One task per platform, mirroring /api/posts/publish/[platform].
 */
export async function POST(request: NextRequest, props: { params: Promise<{ platform: string }> }) {
  const params = await props.params;
  try {
    if (!(await verifyGoogleOidcRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const { postId, platformPostId: queuedPostId, accountId: queuedAccountId } = await request.json();
    const platform = params.platform as SupportedPlatform;

    if (!postId) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }

    if (!SUPPORTED_PLATFORMS.includes(platform)) {
      return NextResponse.json({ error: `Unsupported platform: ${platform}` }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const postSnap = await postRef.get();
    // A hard delete removes the document before this task runs, so the task
    // carries the platform post id and account itself. Tasks queued before
    // that change have neither, and for those a missing document really is
    // the end of it.
    const post = postSnap.exists ? (postSnap.data() as ScheduledPost) : null;
    const status = post?.platformStatus?.[platform];

    let platformPostId: string | undefined;
    let accountId: string | undefined;
    if (post) {
      if (!isPlatformSuccess(status) || !status.postId) {
        console.log(`No successful ${platform} publish recorded for post ${postId}, skipping delete`);
        return NextResponse.json({
          message: `No successful ${platform} publish to delete`,
          postId,
          platform,
          status: 'skipped',
        });
      }
      platformPostId = status.postId;
      accountId = post.accountId;
    } else if (typeof queuedPostId === 'string' && typeof queuedAccountId === 'string') {
      platformPostId = queuedPostId;
      accountId = queuedAccountId;
    } else {
      return NextResponse.json({ message: 'Post not found; skipping', postId, platform }, { status: 200 });
    }
    if (!accountId) {
      return NextResponse.json({
        message: `Post has no bound account; cannot delete platform-side`,
        postId,
        platform,
        status: 'skipped',
      });
    }

    const accountSnap = await adminDb.collection('social_accounts').doc(accountId).get();
    if (!accountSnap.exists) {
      return NextResponse.json({
        message: `Social account ${accountId} no longer exists; cannot delete platform-side`,
        postId,
        platform,
        status: 'skipped',
      });
    }
    const accountData = accountSnap.data();
    const account = {
      id: accountSnap.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate?.(),
      lastSyncAt: accountData?.lastSyncAt?.toDate?.(),
      expiresAt: accountData?.expiresAt?.toDate?.(),
    } as SocialAccount;

    let allSucceeded = false;
    const errors: string[] = [];
    try {
      switch (platform) {
        case 'linkedin':  await deleteFromLinkedIn(account, platformPostId);  break;
        case 'x':         await deleteFromX(account, platformPostId);         break;
        case 'youtube':   await deleteFromYouTube(account, platformPostId);   break;
        case 'threads':   await deleteFromThreads(account, platformPostId);   break;
        case 'facebook':  await deleteFromFacebook(account, platformPostId);  break;
        case 'instagram': await deleteFromInstagram(account, platformPostId); break;
        case 'tiktok':    await deleteFromTikTok(account, platformPostId);    break;
        case 'pinterest': await deleteFromPinterest(account, platformPostId); break;
        case 'bluesky':   await deleteFromBluesky(account, platformPostId);   break;
        case 'discord':   await deleteFromDiscord(account, platformPostId);   break;
        case 'mastodon':  await deleteFromMastodon(account, platformPostId);  break;
        case 'telegram':  await deleteFromTelegram(account, platformPostId);  break;
        case 'google_business': await deleteFromGoogleBusiness(account, platformPostId); break;
        case 'slack':     await deleteFromSlack(account, platformPostId);     break;
      }
      allSucceeded = true;
    } catch (error) {
      // error-reporting: log-only — the platform refused the delete (expired
      // token, post already gone on their side). It is surfaced to the user in
      // `platformDeletionError` and returned as a 400; classifying which of
      // these are our defects is the same problem the publish path has, and is
      // solved there rather than duplicated here.
      const message = error instanceof Error ? error.message : String(error);
      errors.push(message);
      console.error('Failed to delete %s post %s:', platform, platformPostId, error);
    }

    const successCount = allSucceeded ? 1 : 0;
    const failureCount = allSucceeded ? 0 : 1;

    // Only record a successful platform-side deletion. On failure, leave the
    // field unset so we can surface the error and retry if needed.
    if (!post) {
      // Hard-deleted: nowhere to record the outcome but the log.
      if (allSucceeded) console.log(`Deleted ${platform} post ${platformPostId} for removed post ${postId}`);
    } else if (allSucceeded) {
      try {
        await postRef.update({
          [`platformDeletedAt.${platform}`]: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });
      } catch (updateErr) {
        // error-reporting: log-only — bookkeeping on a delete that already
        // happened at the platform
        console.warn('Could not update platformDeletedAt.%s for post %s:', platform, postId, updateErr);
      }
    } else {
      // Persist the error so the UI / logs can show what went wrong.
      try {
        await postRef.update({
          [`platformDeletionError.${platform}`]: {
            message: errors[0] || `Failed to delete from ${platform}`,
            failedAt: Timestamp.now(),
          },
          updatedAt: Timestamp.now(),
        });
      } catch (updateErr) {
        // error-reporting: log-only — bookkeeping on a delete that already
        // happened at the platform
        console.warn('Could not record platformDeletionError.%s for post %s:', platform, postId, updateErr);
      }
    }

    if (!allSucceeded) {
      console.error('[delete/%s] Post %s failed:', platform, postId, errors);
      // 200, not 4xx: Cloud Tasks retries every non-2xx, so the 400 this used
      // to return ran each refused delete three times. The
      // error is persisted above; a retry cannot change a platform's refusal.
      return NextResponse.json({
        message: `Failed to delete from ${platform}`,
        postId,
        platform,
        status: 'failed',
        successCount,
        failureCount,
        errors,
      });
    }

    return NextResponse.json({
      message: `Deleted from ${platform}`,
      postId,
      platform,
      successCount,
      failureCount,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.delete_platform', {
      body: {
        error: 'Internal server error',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      platform: params.platform,
    });
  }
}
