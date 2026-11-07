import { NextRequest, NextResponse } from 'next/server';
import { verifyAuth } from '@/lib/api-auth';
import { serverErrorResponse } from '@/lib/api-error';
import {
  deleteRecurrence,
  recurrenceRefusalAnswer,
  setRecurrenceStatus,
  type RecurrenceOutcome,
} from '@/lib/posts/recurrence/store';

/**
 * /api/recurrences/[recurrenceId]: pause, resume or stop one recurrence from
 * the web list. PATCH { status: "active" | "paused" }; DELETE stops it.
 */

function answer(outcome: RecurrenceOutcome) {
  if (outcome.ok) return NextResponse.json({ recurrence: outcome.recurrence });
  // error-reporting: log-only — a refusal is a product outcome, answered with its code.
  const a = recurrenceRefusalAnswer(outcome.refusal);
  return NextResponse.json(
    { error: a.message, code: a.code, ...(a.upgradeUrl ? { upgradeUrl: a.upgradeUrl } : {}) },
    { status: a.status },
  );
}

async function actor(request: NextRequest): Promise<string | null> {
  try {
    return (await verifyAuth(request)).userId;
  } catch {
    // error-reporting: log-only — an unverifiable token is answered with a 401, which is the check working
    return null;
  }
}

export async function PATCH(request: NextRequest, props: { params: Promise<{ recurrenceId: string }> }) {
  const { recurrenceId } = await props.params;
  const userId = await actor(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is answered by the 400 below.
      .catch(() => null)) as { status?: unknown } | null;
    if (body?.status !== 'active' && body?.status !== 'paused') {
      return NextResponse.json({ error: '`status` must be "active" or "paused".', code: 'invalid_body' }, { status: 400 });
    }
    return answer(await setRecurrenceStatus({ id: recurrenceId, actorId: userId, status: body.status }));
  } catch (error) {
    return serverErrorResponse(error, 'api.recurrences.status', { body: { error: 'Failed to update.' }, recurrenceId });
  }
}

export async function DELETE(request: NextRequest, props: { params: Promise<{ recurrenceId: string }> }) {
  const { recurrenceId } = await props.params;
  const userId = await actor(request);
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return answer(await deleteRecurrence({ id: recurrenceId, actorId: userId }));
  } catch (error) {
    return serverErrorResponse(error, 'api.recurrences.delete', { body: { error: 'Failed to stop it.' }, recurrenceId });
  }
}
