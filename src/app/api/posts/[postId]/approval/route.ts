import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { sendRefusal } from '@/lib/api-v1/commit-refusals';
import { MAX_SCHEDULE_DAYS } from '@/lib/posts/schedule-window';
import { approvePost, requestChanges, type DecisionRefusal } from '@/lib/posts/approve-post';

/**
 * POST /api/posts/[postId]/approval — a workspace member's answer to a post
 * held for approval (Agency).
 *
 * Body: { decision: 'approve' | 'changes', note?: string, at?: ISO 8601 }.
 * `approve` sends the post the way it was asked for (`approvePost`), or at
 * `at` when the reviewer picks a new time (the asked-for time passed while it
 * waited). `changes` hands it back to its author as a draft with `note`.
 *
 * 200: { success, postId, decision, sent?, at? }. Refusals carry a `code`:
 * 400 `invalid_body` / `invalid_time` / a platform rule the send hit,
 * 403 `forbidden` (not a member, or no approvals on the plan), 404, 409
 * `not_pending`, and the plan or account's own 409s when the replayed send
 * is refused (the post stays pending, so the reviewer can pick another time).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  let userId: string;
  try {
    ({ userId } = await verifyAuth(request));
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401,
    // which is the check working
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    const decision = body?.decision;
    if (decision !== 'approve' && decision !== 'changes') {
      return NextResponse.json({ error: "`decision` must be 'approve' or 'changes'.", code: 'invalid_body' }, { status: 400 });
    }
    if (body?.note !== undefined && typeof body.note !== 'string') {
      return NextResponse.json({ error: '`note` must be text.', code: 'invalid_body' }, { status: 400 });
    }
    let at: Date | undefined;
    if (body?.at !== undefined && body.at !== null) {
      at = typeof body.at === 'string' ? new Date(body.at) : undefined;
      if (!at || Number.isNaN(at.getTime())) {
        return NextResponse.json({ error: '`at` must be an ISO 8601 date and time.', code: 'invalid_body' }, { status: 400 });
      }
    }

    // The post names its workspace; the decision checks the caller belongs to it.
    const snap = await getAdminDb().collection('posts').doc(postId).get();
    const workspaceId = snap.exists ? snap.data()?.workspaceId : undefined;
    if (typeof workspaceId !== 'string' || !workspaceId) {
      return NextResponse.json({ error: 'Post not found', code: 'not_found' }, { status: 404 });
    }

    const input = { postId, workspaceId, actor: userId, via: 'app' as const };
    if (decision === 'changes') {
      const outcome = await requestChanges({ ...input, note: body?.note as string | undefined });
      if (!outcome.ok) return decisionRefusal(outcome.refusal);
      return NextResponse.json({ success: true, postId, decision });
    }

    const outcome = await approvePost({ ...input, at });
    if (!outcome.ok) return decisionRefusal(outcome.refusal);
    return NextResponse.json({ success: true, postId, decision, sent: outcome.sent, at: outcome.at.toISOString() });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.approval', {
      body: { error: 'Failed to record the decision.' },
      distinctId: userId,
      postId,
    });
  }
}

// error-reporting: log-only — every refusal here is a product outcome (not a
// member, not pending, a time out of range, the plan or the account with no
// room), answered with a coded 4xx the review UI words itself.
function decisionRefusal(refusal: DecisionRefusal) {
  switch (refusal.kind) {
    case 'not_found':
      return NextResponse.json({ error: 'Post not found', code: 'not_found' }, { status: 404 });
    case 'forbidden':
      return NextResponse.json(
        { error: 'Only a member of this workspace on a plan with approvals can decide.', code: 'forbidden' },
        { status: 403 },
      );
    case 'not_pending':
      return NextResponse.json(
        { error: 'This post is not waiting for approval.', code: 'not_pending', status: refusal.status ?? null },
        { status: 409 },
      );
    case 'invalid_time':
      return NextResponse.json(
        {
          error:
            refusal.reason === 'past'
              ? 'Pick a time in the future, or publish it now.'
              : `On Free, posts can be scheduled up to ${MAX_SCHEDULE_DAYS} days ahead; every paid plan schedules any time.`,
          code: 'invalid_time',
          reason: refusal.reason,
        },
        { status: 400 },
      );
    case 'send': {
      // The send's own refusal, in the API's codes (quota_exceeded,
      // daily_cap_reached, posting_too_close, a platform rule).
      const sent = sendRefusal(refusal.refusal);
      return NextResponse.json({ error: sent.message, code: sent.code, ...(sent.details ?? {}) }, { status: sent.status });
    }
  }
}
