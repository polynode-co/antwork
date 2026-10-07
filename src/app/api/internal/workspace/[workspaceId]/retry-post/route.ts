import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { serverErrorResponse } from '@/lib/api-error';
import { commitPost, PostQuotaExceededError, quotaRefusalPayload } from '@/lib/posts/commit-post';

const adminDb = getAdminDb();

const NOT_FAILED_MESSAGES: Record<string, string> = {
  scheduled:
    'This post is already queued to publish, so there is nothing to retry. It usually goes out within a minute; check it with get_post.',
  published: 'This post is already published, so there is nothing to retry.',
  draft: 'This post is a draft that was never sent. Use schedule_post or publish_post instead of a retry.',
  other: 'Only a post whose publish failed can be retried, and this one has not failed.',
};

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

    // A machine code, not a sentence: the agent turns a coded refusal into an
    // answer the model can act on, and anything else into an $exception. On
    // 2026-10-07 the model retried a post ten seconds after publish_post had
    // queued it, and the free-text refusal here filed an error issue for what
    // is just "it is already on its way".
    if (postData.status !== 'failed') {
      return NextResponse.json(
        {
          error: 'post_not_failed',
          status: postData.status ?? null,
          message: NOT_FAILED_MESSAGES[postData.status as string] ?? NOT_FAILED_MESSAGES.other,
        },
        { status: 409 }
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

    // A retry is failed -> scheduled, and failed posts hold no slot, so this
    // genuinely consumes one. Commit before minting the task.
    try {
      await commitPost({
        postId,
        ownerId: postData.ownerId as string,
        workspaceId: params.workspaceId,
        toStatus: 'scheduled',
        deliverAt: scheduledFor,
        surface: 'internal_retry',
        fields: {
          platformStatus: FieldValue.delete(),
          errorMessage: FieldValue.delete(),
        },
      });
    } catch (error) {
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json({ ...quotaRefusalPayload(error), postId }, { status: 429 });
      }
      throw error;
    }

    const cloudTaskName = await CloudTasksService.schedulePost(
      postId,
      scheduledFor,
      platform,
      false,
    );

    await postDoc.ref.update({
      cloudTaskName,
      updatedAt: Timestamp.now(),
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
