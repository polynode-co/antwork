import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace } from '@/lib/workspace-access';
import {
  deleteRecurrence,
  getRecurrence,
  recurrenceRefusalAnswer,
  setRecurrence,
  type RecurrenceOutcome,
} from '@/lib/posts/recurrence/store';

/**
 * /api/posts/[postId]/recurrence: the web app's repeat and evergreen controls
 * on one post (`lib/posts/recurrence/store.ts`).
 *
 * GET    → { recurrence: RecurrenceView | null }
 * PUT    { repeat?: {every, unit, until?, count?} | null, evergreen?: boolean,
 *          evergreenPerWeek?: number, variants?: string[] } → { recurrence }
 * DELETE → stops it.
 * Refusals carry a `code` (`recurrenceRefusalAnswer`), 402 on Free.
 */

async function actor(request: NextRequest): Promise<string | null> {
  try {
    return (await verifyAuth(request)).userId;
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, which is the check working
    return null;
  }
}

function answer(outcome: RecurrenceOutcome) {
  if (outcome.ok) return NextResponse.json({ recurrence: outcome.recurrence });
  // error-reporting: log-only — a refusal is a product outcome, answered with its code.
  const a = recurrenceRefusalAnswer(outcome.refusal);
  return NextResponse.json(
    { error: a.message, code: a.code, ...(a.upgradeUrl ? { upgradeUrl: a.upgradeUrl } : {}) },
    { status: a.status },
  );
}

const unauthorized = () => NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

export async function GET(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  const userId = await actor(request);
  if (!userId) return unauthorized();
  try {
    const post = (await getAdminDb().collection('posts').doc(postId).get()).data();
    if (!post || !(await canInWorkspace(userId, String(post.workspaceId ?? ''), 'send_post'))) {
      return NextResponse.json({ error: 'Post not found.', code: 'post_not_found' }, { status: 404 });
    }
    return NextResponse.json({ recurrence: await getRecurrence(postId) });
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.recurrence.get', { body: { error: 'Failed to read the repeat.' }, postId });
  }
}

export async function PUT(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  const userId = await actor(request);
  if (!userId) return unauthorized();
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'A JSON body is required.', code: 'invalid_body' }, { status: 400 });
    }
    if (body.evergreen !== undefined && typeof body.evergreen !== 'boolean') {
      return NextResponse.json({ error: '`evergreen` must be true or false.', code: 'invalid_body' }, { status: 400 });
    }
    return answer(
      await setRecurrence({
        postId,
        actorId: userId,
        ...('repeat' in body ? { repeat: body.repeat } : {}),
        ...(typeof body.evergreen === 'boolean' ? { evergreen: body.evergreen } : {}),
        ...('evergreenPerWeek' in body ? { evergreenPerWeek: body.evergreenPerWeek } : {}),
        ...('variants' in body ? { variants: body.variants } : {}),
        surface: 'web',
      }),
    );
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.recurrence.set', { body: { error: 'Failed to save the repeat.' }, postId });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ postId: string }> }) {
  const { postId } = await props.params;
  const userId = await actor(request);
  if (!userId) return unauthorized();
  try {
    // By the recurrence's own workspace, so it can be stopped after its
    // source post was deleted.
    const outcome = await deleteRecurrence({ id: postId, actorId: userId });
    if (!outcome.ok && outcome.refusal.kind === 'recurrence_not_found') return NextResponse.json({ recurrence: null });
    return answer(outcome);
  } catch (error) {
    return serverErrorResponse(error, 'api.posts.recurrence.delete', { body: { error: 'Failed to stop the repeat.' }, postId });
  }
}
