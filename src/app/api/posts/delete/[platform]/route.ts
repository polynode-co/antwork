import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import { getAdminDb, admin } from '@/lib/firebase-admin';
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
} from '@/lib/platforms';

const adminDb = getAdminDb();

function verifyCloudTasksRequest(): boolean {
  const headersList = headers();
  const taskName = headersList.get('X-CloudTasks-TaskName');
  const queueName = headersList.get('X-CloudTasks-QueueName');
  return !!(taskName && queueName);
}

const SUPPORTED_PLATFORMS = ['linkedin', 'x', 'youtube', 'threads', 'facebook', 'instagram', 'tiktok', 'pinterest'] as const;
type SupportedPlatform = typeof SUPPORTED_PLATFORMS[number];

function isPlatformSuccess(value: unknown): value is PlatformSuccess {
  return !!(value && typeof value === 'object' && 'status' in value && (value as { status: string }).status === 'success');
}

/**
 * Cloud Tasks handler: delete a post from a single social platform.
 * One task per platform, mirroring /api/posts/publish/[platform].
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { platform: string } }
) {
  try {
    if (!verifyCloudTasksRequest()) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Tasks' },
        { status: 401 }
      );
    }

    const { postId } = await request.json();
    const platform = params.platform as SupportedPlatform;

    if (!postId) {
      return NextResponse.json({ error: 'Post ID is required' }, { status: 400 });
    }

    if (!SUPPORTED_PLATFORMS.includes(platform)) {
      return NextResponse.json({ error: `Unsupported platform: ${platform}` }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const postSnap = await postRef.get();

    if (!postSnap.exists) {
      // Post is already gone; nothing to delete platform-side.
      return NextResponse.json({ message: 'Post not found; skipping', postId, platform }, { status: 200 });
    }

    const post = postSnap.data() as ScheduledPost;
    const status = post.platformStatus?.[platform];

    if (!isPlatformSuccess(status) || !status.postId) {
      console.log(`No successful ${platform} publish recorded for post ${postId}, skipping delete`);
      return NextResponse.json({
        message: `No successful ${platform} publish to delete`,
        postId,
        platform,
        status: 'skipped',
      });
    }

    const platformPostId = status.postId;
    const accountId = post.accountId;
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
      }
      allSucceeded = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(message);
      console.error(`Failed to delete ${platform} post ${platformPostId}:`, error);
    }

    const successCount = allSucceeded ? 1 : 0;
    const failureCount = allSucceeded ? 0 : 1;

    // Only record a successful platform-side deletion. On failure, leave the
    // field unset so we can surface the error and retry if needed.
    if (allSucceeded) {
      try {
        await postRef.update({
          [`platformDeletedAt.${platform}`]: admin.firestore.Timestamp.now(),
          updatedAt: admin.firestore.Timestamp.now(),
        });
      } catch (updateErr) {
        console.warn(`Could not update platformDeletedAt.${platform} for post ${postId}:`, updateErr);
      }
    } else {
      // Persist the error so the UI / logs can show what went wrong.
      try {
        await postRef.update({
          [`platformDeletionError.${platform}`]: {
            message: errors[0] || `Failed to delete from ${platform}`,
            failedAt: admin.firestore.Timestamp.now(),
          },
          updatedAt: admin.firestore.Timestamp.now(),
        });
      } catch (updateErr) {
        console.warn(`Could not record platformDeletionError.${platform} for post ${postId}:`, updateErr);
      }
    }

    if (!allSucceeded) {
      console.error(`[delete/${platform}] Post ${postId} failed:`, errors);
      // 4xx so Cloud Tasks does not retry; user-visible errors are persisted above.
      return NextResponse.json(
        {
          message: `Failed to delete from ${platform}`,
          postId,
          platform,
          successCount,
          failureCount,
          errors,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      message: `Deleted from ${platform}`,
      postId,
      platform,
      successCount,
      failureCount,
    });
  } catch (error) {
    console.error(`Unexpected error deleting from ${params.platform}:`, error);
    return NextResponse.json(
      {
        error: 'Internal server error',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
