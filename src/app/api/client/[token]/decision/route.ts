import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { callerIp, rateLimit } from '@/lib/rate-limit';
import { resolveClientLinkToken } from '@/lib/client-links/client-links';
import { clientActor } from '@/lib/client-links/actor';
import { sendRefusal } from '@/lib/api-v1/commit-refusals';
import { approvePost, requestChanges, type DecisionRefusal } from '@/lib/posts/approve-post';

export const dynamic = 'force-dynamic';

/** Decisions per caller per window: a client reviewing a week of posts never meets it. */
const DECISIONS_PER_WINDOW = 30;
const WINDOW_MS = 10 * 60_000;
const NOTE_MAX = 2000;

/**
 * POST /api/client/[token]/decision: a client's answer, from their client
 * link (Agency), to a post held for approval. No login: the link token is
 * the credential, and it must still have the `review` scope.
 *
 * Body: { postId, decision: 'approve' | 'changes', note? }. `approve` sends
 * the post the way it was asked for (`approvePost`, `via: 'client_link'`);
 * `changes` hands it back to its author as a draft with the note. Recorded
 * as `client:<linkId>`. The engine captures `post_approved` /
 * `post_changes_requested`, so nothing is captured here.
 *
 * 200: { ok, decision, sent?, at? }. Refusals carry a `code` and a sentence
 * the page can show: 404 `not_found` (an unknown or dead link, or a post
 * that is not this workspace's), 409 `not_pending`, 409 with the send's code
 * when the post could not go out, 429 `rate_limited`, 400 `invalid_body`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;

  // Counted before any read, so a flood costs us nothing but this.
  const limited = rateLimit(`client-decision:${callerIp(request.headers) ?? token.slice(0, 24)}`, DECISIONS_PER_WINDOW, WINDOW_MS);
  if (!limited.allowed) {
    // error-reporting: log-only — the limiter working
    return NextResponse.json(
      { error: 'Too many answers in a row. Wait a few minutes and try again.', code: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limited.retryAfterSeconds) } }
    );
  }

  let linkId: string | undefined;
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    const postId = body?.postId;
    const decision = body?.decision;
    const note = body?.note;
    if (typeof postId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(postId) || (decision !== 'approve' && decision !== 'changes')) {
      return NextResponse.json({ error: 'Something is missing from that answer.', code: 'invalid_body' }, { status: 400 });
    }
    if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > NOTE_MAX)) {
      return NextResponse.json({ error: `Keep the note under ${NOTE_MAX} characters.`, code: 'invalid_body' }, { status: 400 });
    }

    const link = await resolveClientLinkToken(token, 'review');
    if (!link) return notFound();
    linkId = link.id;

    // `workspaceId` is the link's, never the request's: the engine refuses a
    // post in any other workspace as not found.
    const input = { postId, workspaceId: link.workspaceId, actor: clientActor(link.id), via: 'client_link' as const };
    if (decision === 'changes') {
      const outcome = await requestChanges({ ...input, note: typeof note === 'string' ? note : undefined });
      if (!outcome.ok) return refused(outcome.refusal);
      return NextResponse.json({ ok: true, decision });
    }
    const outcome = await approvePost(input);
    if (!outcome.ok) return refused(outcome.refusal);
    return NextResponse.json({ ok: true, decision, sent: outcome.sent, at: outcome.at.toISOString() });
  } catch (error) {
    return serverErrorResponse(error, 'api.client.decision', {
      body: { error: 'Your answer did not go through. Please try again.', code: 'failed' },
      clientLinkId: linkId,
    });
  }
}

// error-reporting: log-only — a dead link or a post that is not the link's is
// answered like a page that does not exist
function notFound() {
  return NextResponse.json({ error: 'This post is no longer here.', code: 'not_found' }, { status: 404 });
}

// error-reporting: log-only — every refusal is a product outcome (already
// decided, the plan or the account with no room), worded for the client
function refused(refusal: DecisionRefusal) {
  switch (refusal.kind) {
    case 'not_found':
    case 'forbidden':
      return notFound();
    case 'not_pending':
      return NextResponse.json(
        { error: 'This post was already answered or taken back. Reload to see where it stands.', code: 'not_pending' },
        { status: 409 }
      );
    case 'invalid_time':
      return NextResponse.json({ error: 'This post needs a new time from the team.', code: 'invalid_time' }, { status: 409 });
    case 'send': {
      // The send's own refusal (quota, daily cap, spacing, a platform rule).
      // The post stays pending; the team sees why in the app.
      const sent = sendRefusal(refusal.refusal);
      return NextResponse.json(
        { error: 'This post cannot go out right now. It stays waiting and the team can fix it.', code: sent.code },
        { status: 409 }
      );
    }
  }
}
