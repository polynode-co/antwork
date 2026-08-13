import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/retry-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to retry a failed post.
 * Clears platform errors and reschedules via Cloud Tasks (1 minute from now).
 *
 * Body: { postId: string }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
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

    const platform = postData.platform as string | undefined;
    if (!platform) {
      return NextResponse.json({ error: 'Post is not bound to a platform' }, { status: 400 });
    }

    // Cancel existing Cloud Task
    if (postData.cloudTaskName) {
      try {
        await CloudTasksService.cancelScheduledPost(postData.cloudTaskName as string);
      } catch {
        // error-reporting: log-only — cancelling a task that has already run or
        // expired is the expected case
        // Continue — old task may have already expired
      }
    }

    // Reschedule 1 minute from now
    const scheduledFor = new Date();
    scheduledFor.setMinutes(scheduledFor.getMinutes() + 1);

    const cloudTaskName = await CloudTasksService.schedulePost(
      postId,
      scheduledFor,
      platform,
      false,
    );

    await postDoc.ref.update({
      status: 'scheduled',
      scheduledFor: admin.firestore.Timestamp.fromDate(scheduledFor),
      platformStatus: admin.firestore.FieldValue.delete(),
      errorMessage: admin.firestore.FieldValue.delete(),
      cloudTaskName,
      updatedAt: admin.firestore.Timestamp.now(),
    });

    return NextResponse.json({
      success: true,
      postId,
      scheduledFor: scheduledFor.toISOString(),
      platform,
      message: 'Post rescheduled for retry',
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.retry_post', {
      body: { error: 'Failed to retry post' },
      workspaceId: params.workspaceId,
    });
  }
}
