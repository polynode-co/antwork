import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { serverErrorResponse } from '@/lib/api-error';
import { dispatchRefusal } from '@/lib/posts/dispatch-guards';
import { PostQuotaExceededError, quotaRefusalPayload } from '@/lib/posts/commit-post';
import { dailyCapRefusalPayload, isDailyCapRefusal } from '@/lib/posts/daily-cap';
import { isPostingGuardRefusal, postingGuardRefusalPayload } from '@/lib/posts/posting-guards';
import { requeueFailedPost } from '@/lib/posts/retry-post';
import { accountDispatchRefusal, postAccountId } from '@/lib/posts/account-guard';
import { internalActorRefusal } from '@/lib/mcp/internal-actor';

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
 * Body: { postId: string, actorId: string } — the actor must be a member
 * allowed to send posts (`internalActorRefusal`: 403 `not_a_member`); then the
 * account check (`accountDispatchRefusal`) runs, its reconnect links signed for
 * the actor.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { postId, actorId } = await request.json();
    if (!postId) {
      return NextResponse.json({ error: 'postId is required' }, { status: 400 });
    }
    const actorRefusal = await internalActorRefusal(actorId, params.workspaceId, 'send_post');
    if (actorRefusal) return actorRefusal;

    const postDoc = await adminDb.collection('posts').doc(postId).get();
    if (!postDoc.exists) {
      return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    }

    const postData = postDoc.data()!;
    if (postData.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Post does not belong to this workspace' }, { status: 403 });
    }

    if (typeof actorId === 'string' && actorId) {
      const accountRefusal = await accountDispatchRefusal(params.workspaceId, postAccountId(postData), actorId, 'retry');
      // error-reporting: log-only — the account cannot post: a product refusal the model relays with its link.
      if (accountRefusal) return NextResponse.json(accountRefusal, { status: 409 });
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

    // The dispatch guards (`dispatchRefusal`): refuse what the platform would
    // reject, before quota or Cloud Tasks, with the composer link that fixes it.
    const guardRefusal = await dispatchRefusal(postId, postData, params.workspaceId);
    if (guardRefusal) {
      // error-reporting: log-only — the post breaks a platform rule (over the
      // limit, media missing or wrong): a product refusal the model relays.
      return NextResponse.json({ ...guardRefusal, postId }, { status: 400 });
    }

    let scheduledFor: Date;
    try {
      ({ scheduledFor } = await requeueFailedPost(postDoc, params.workspaceId, 'internal_retry'));
    } catch (error) {
      if (isDailyCapRefusal(error)) {
        // error-reporting: log-only — the account's daily cap, a product outcome
        return NextResponse.json({ ...dailyCapRefusalPayload(error), postId }, { status: 429 });
      }
      if (error instanceof PostQuotaExceededError) {
        // error-reporting: log-only — a plan limit refusal, answered with a 429 —
        // a product outcome, not a defect
        return NextResponse.json({ ...quotaRefusalPayload(error), postId }, { status: 429 });
      }
      if (isPostingGuardRefusal(error)) {
        // error-reporting: log-only — a platform-standing refusal (duplicate or
        // burst on one account): a product outcome. Coded, so the agent's
        // nextjs_client raises InternalRefusal and the tool re-emits it.
        return NextResponse.json({ ...postingGuardRefusalPayload(error), postId }, { status: 409 });
      }
      throw error;
    }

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
