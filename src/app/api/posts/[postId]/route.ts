import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { roleIn } from '@/lib/workspace-roles';
import { postsReplacing } from '@/lib/posts/replaced-posts';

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
    const postData = postDoc.data();

    // Missing or soft-deleted. A draft sent from the composer is deleted and
    // replaced by new posts that name it in `replacesPostIds`; a link to the
    // draft says where it went, like MCP get_post (#2988). Only to someone
    // with access to the workspace, since it reveals post ids in it.
    if (!postDoc.exists || postData?.deletedAt) {
      const workspaceSnap = await adminDb.collection('workspaces').doc(workspaceId).get();
      const workspace = workspaceSnap.data();
      const canSee = workspaceSnap.exists && workspace?.isActive !== false && !workspace?.deletedAt && roleIn(workspace, userId);
      const replacedBy = canSee ? await postsReplacing(adminDb, postId, workspaceId) : [];
      if (replacedBy.length > 0) {
        return NextResponse.json(
          { error: 'This draft was sent and replaced by new posts', code: 'post_replaced', replacedBy },
          { status: 404 }
        );
      }
      return NextResponse.json(
        { error: 'Post not found', code: 'post_not_found' },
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
    if (workspaceData?.isActive === false || workspaceData?.deletedAt) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }

    // Check if user is owner or member
    if (!roleIn(workspaceData, userId)) {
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

