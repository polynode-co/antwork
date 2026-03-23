import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/schedule-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to schedule a post.
 * Creates Cloud Tasks that execute publishing at the scheduled time.
 *
 * Body: { postId: string, scheduledFor: string (ISO 8601) }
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
    const { postId, scheduledFor } = await request.json();
    if (!postId || !scheduledFor) {
      return NextResponse.json({ error: 'postId and scheduledFor are required' }, { status: 400 });
    }

    const scheduleDate = new Date(scheduledFor);
    if (isNaN(scheduleDate.getTime())) {
      return NextResponse.json({ error: 'Invalid scheduledFor date' }, { status: 400 });
    }

    if (scheduleDate <= new Date()) {
      return NextResponse.json({ error: 'scheduledFor must be in the future' }, { status: 400 });
    }

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (postData.status === 'published') {
      return NextResponse.json({ error: 'Post is already published' }, { status: 400 });
    }

    const platforms = postData.platforms || [];
    if (platforms.length === 0) {
      return NextResponse.json({ error: 'No platforms specified on this post' }, { status: 400 });
    }

    // Cancel existing Cloud Tasks if rescheduling
    const existingTasks = postData.cloudTaskNames || {};
    if (Object.keys(existingTasks).length > 0) {
      await CloudTasksService.cancelScheduledPostTasks(existingTasks);
    }

    // Schedule via Cloud Tasks
    const cloudTaskNames = await CloudTasksService.schedulePost(
      postId,
      scheduleDate,
      platforms,
      false // not immediate
    );

    await adminDb.collection('posts').doc(postId).update({
      status: 'scheduled',
      scheduledFor: scheduleDate,
      cloudTaskNames,
      updatedAt: new Date(),
    });

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduleDate.toISOString(),
      platforms,
    });
  } catch (error) {
    console.error('[internal/schedule-post] Error:', error);
    return NextResponse.json(
      { error: 'Failed to schedule post' },
      { status: 500 }
    );
  }
}
