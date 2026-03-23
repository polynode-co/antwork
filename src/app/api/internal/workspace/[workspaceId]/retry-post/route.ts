import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/retry-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to retry a failed post.
 * Clears platform errors and reschedules via Cloud Tasks (1 minute from now).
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

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status !== 'failed') {
      return NextResponse.json(
        { error: `Post is not in failed status (current: ${postData.status})` },
        { status: 400 }
      );
    }

    const platforms = postData.platforms || [];
    if (platforms.length === 0) {
      return NextResponse.json({ error: 'No platforms specified on this post' }, { status: 400 });
    }

    // Cancel existing Cloud Tasks
    if (postData.cloudTaskNames) {
      try {
        await CloudTasksService.cancelScheduledPostTasks(postData.cloudTaskNames);
      } catch {
        // Continue — old tasks may have already expired
      }
    }

    // Reschedule 1 minute from now
    const scheduledFor = new Date();
    scheduledFor.setMinutes(scheduledFor.getMinutes() + 1);

    const cloudTaskNames = await CloudTasksService.schedulePost(
      postId,
      scheduledFor,
      platforms,
      false
    );

    await postDoc.ref.update({
      status: 'scheduled',
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledFor),
      platformStatus: admin.firestore.FieldValue.delete(),
      errorMessage: admin.firestore.FieldValue.delete(),
      cloudTaskNames,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    });

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduledFor.toISOString(),
      platforms,
      message: 'Post rescheduled for retry',
    });
  } catch (error) {
    console.error('[internal/retry-post] Error:', error);
    return NextResponse.json({ error: 'Failed to retry post' }, { status: 500 });
  }
}
