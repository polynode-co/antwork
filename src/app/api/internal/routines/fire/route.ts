import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { fireRoutineDue, type FireTask } from '@/lib/routines/fire';

/**
 * POST /api/internal/routines/fire — one due run of a routine Antwork starts.
 *
 * Cloud Tasks (OIDC, the app SA) calls it at the due time; see
 * `src/lib/routines/fire.ts`. 200 ends the task (fired, failed for good, or
 * nothing to do); 503 asks for a retry on the queue's backoff, which is safe:
 * the due time is claimed before anything is sent, and a fire that got through
 * is never sent again.
 */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let task: FireTask;
  try {
    task = (await request.json()) as FireTask;
  } catch {
    // error-reporting: log-only — a body we did not enqueue; 200 so it is not retried.
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }
  if (typeof task?.routineId !== 'string' || !task.routineId || task.routineId.includes('/') || !Number.isFinite(task.dueAt) || !Number.isInteger(task.gen)) {
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }

  try {
    const result = await fireRoutineDue({ routineId: task.routineId, dueAt: task.dueAt, gen: task.gen });
    return NextResponse.json({ ok: true, ...result }, { status: result.outcome === 'retry' ? 503 : 200 });
  } catch (error) {
    // Our own failure (Firestore, a bug): reported, and retried by Cloud Tasks.
    return serverErrorResponse(error, 'api.internal.routines.fire', { routineId: task.routineId });
  }
}
