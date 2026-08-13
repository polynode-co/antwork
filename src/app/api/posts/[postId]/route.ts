import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

// Defensive timestamp → Date. Post docs in the wild carry a mix of shapes:
// real Firestore Timestamps, plain {seconds,nanoseconds} maps (docs written
// through JSON round-trips), ISO strings, and Dates. `?.toDate()` throws a
// 500 on the map/string shapes ("toDate is not a function"), so normalize
// every shape here instead of assuming Timestamp.
function toDateSafe(value: unknown): Date | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) return value;
  const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
  if (typeof v.toDate === 'function') return v.toDate();
  const seconds = typeof v.seconds === 'number' ? v.seconds
    : typeof v._seconds === 'number' ? v._seconds : null;
  if (seconds !== null) return new Date(seconds * 1000);
  if (typeof value === 'string' || typeof value === 'number') {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return undefined;
}

export async function GET(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let authenticatedUserId: string | undefined;
  const params = await props.params;
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    authenticatedUserId = authResult.userId;

    const { searchParams } = new URL(request.url);
    const workspaceId = searchParams.get('workspaceId');

    if (!workspaceId) {
      return NextResponse.json(
        { error: 'Missing workspaceId' },
        { status: 400 }
      );
    }

    // Use authenticated user ID
    const userId = authenticatedUserId;

    const postId = params.postId;

    // Fetch the post
    const postDoc = await adminDb.collection('posts').doc(postId).get();

    if (!postDoc.exists) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    const postData = postDoc.data();

    // Treat soft-deleted posts as 404.
    if (postData?.deletedAt) {
      return NextResponse.json(
        { error: 'Post not found' },
        { status: 404 }
      );
    }

    // Verify workspace ownership
    if (postData?.workspaceId !== workspaceId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Check if user has access to this workspace
    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json(
        { error: 'Workspace not found' },
        { status: 404 }
      );
    }

    const workspaceData = workspaceDoc.data();
    if (workspaceData?.isActive === false) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceMembers = workspaceData?.members || [];

    // Check if user is owner or member
    if (workspaceData?.ownerId !== userId && !workspaceMembers.includes(userId)) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    // Convert Firestore timestamps to Date objects
    const post: ScheduledPost = {
      id: postDoc.id,
      ...postData,
      scheduledFor: toDateSafe(postData?.scheduledFor) || new Date(),
      createdAt: toDateSafe(postData?.createdAt) || new Date(),
      updatedAt: toDateSafe(postData?.updatedAt) || new Date(),
      publishedAt: toDateSafe(postData?.publishedAt),
    } as ScheduledPost;

    // Single-account: return just the post's bound account. We still query the
    // workspace's social_accounts collection so the response shape (an array)
    // stays compatible with consumers, but it always has 0 or 1 entries.
    const socialAccounts: SocialAccount[] = [];
    if (post.accountId) {
      const accountSnap = await adminDb.collection('social_accounts').doc(post.accountId).get();
      if (accountSnap.exists) {
        const data = accountSnap.data();
        if (data?.workspaceId === workspaceId) {
          socialAccounts.push({
            id: accountSnap.id,
            ...data,
            connectedAt: data?.connectedAt?.toDate?.(),
            lastSyncAt: data?.lastSyncAt?.toDate?.(),
            expiresAt: data?.expiresAt?.toDate?.(),
          } as SocialAccount);
        }
      }
    }

    return NextResponse.json({
      post,
      socialAccounts,
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.posts.get', {
      distinctId: authenticatedUserId,
      body: {
        error: 'Failed to fetch post',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}

