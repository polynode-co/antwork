import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/delete-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to delete a post.
 * Cancels any pending Cloud Tasks before deleting the Firestore document so
 * the queue cannot fire stale publish requests for a post that no longer exists.
 *
 * Body: { postId: string }
 */
export async function POST(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  const authHeader = request.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }

    const postRef = adminDb.collection('posts').doc(postId);
    const postDoc = await postRef.get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status === 'published') {
      return NextResponse.json(
        { error: 'Cannot delete posts that have been published' },
        { status: 403 }
      );
    }

    // Cancel any pending Cloud Tasks (handle both new per-platform map and legacy single name)
    const cloudTaskNames = postData.cloudTaskNames;
    const legacyCloudTaskName = postData.cloudTaskName;
    if (cloudTaskNames) {
      await CloudTasksService.cancelScheduledPostTasks(cloudTaskNames);
    } else if (legacyCloudTaskName) {
      await CloudTasksService.cancelScheduledPost(legacyCloudTaskName);
    }

    await postRef.delete();

    return NextResponse.json({ success: true, postId });
  } catch (error) {
    console.error('[internal/delete-post] Error:', error);
    return NextResponse.json(
      { error: 'Failed to delete post' },
      { status: 500 }
    );
  }
}
