import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import type { ScheduledPost, SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function GET(
  request: NextRequest,
  { params }: { params: { postId: string } }
) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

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
      scheduledFor: postData?.scheduledFor?.toDate() || new Date(),
      createdAt: postData?.createdAt?.toDate() || new Date(),
      updatedAt: postData?.updatedAt?.toDate() || new Date(),
      publishedAt: postData?.publishedAt?.toDate(),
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
    console.error('Error fetching post:', error);
    return NextResponse.json(
      { 
        error: 'Failed to fetch post',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}

