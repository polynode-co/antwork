import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp, FieldValue } from 'firebase-admin/firestore';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/unschedule-post
 *
 * Internal endpoint called by the agent service (OIDC auth) to move a
 * scheduled post back to draft.
 *
 * The Cloud Task is the whole point. `update_post(status="draft")` used to
 * write the status straight to Firestore, which left the queued task alive —
 * so a post the user had moved back to draft published anyway at its old
 * time. The web app's own "Move to draft" (api/posts/disapprove) has always
 * cancelled it; this is that same sequence behind OIDC.
 *
 * Quota is deliberately not released, matching disapprove. Scheduling spends
 * an allowance and un-scheduling does not refund it, and a second refund rule
 * living only on the agent's path would be worse than the shared one.
 *
 * Body: { postId: string }
 */
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string }> },
) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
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
      return NextResponse.json(
        { error: 'Post does not belong to this workspace' },
        { status: 403 },
      );
    }

    // Already a draft is the caller's desired end state, so it is a no-op
    // rather than an error. Published is not reversible from here.
    if (postData.status === 'published') {
      // A machine code, not prose: `nextjs_client` only treats a coded 4xx as a
      // refusal. As prose it became "Failed to publish post <id>" and an
      // `$exception`, and ChatGPT retried an edited, already-live post three
      // times (prd, 2026-10-12).
      return NextResponse.json(
        { error: 'post_already_published', message: 'This post is already published, so it cannot be moved back to draft.' },
        { status: 409 },
      );
    }
    if (postData.status !== 'scheduled') {
      return NextResponse.json({ success: true, postId, alreadyDraft: true });
    }

    const cloudTaskName = postData.cloudTaskName as string | undefined;
    if (cloudTaskName) {
      await CloudTasksService.cancelScheduledPost(cloudTaskName);
    }

    const updateData: Record<string, unknown> = {
      status: 'draft',
      updatedAt: Timestamp.now(),
    };
    if (cloudTaskName) {
      updateData.cloudTaskName = FieldValue.delete();
    }
    await postRef.update(updateData);

    return NextResponse.json({ success: true, postId });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.unschedule_post', {
      body: { error: 'Failed to unschedule post' },
      workspaceId: params.workspaceId,
    });
  }
}
