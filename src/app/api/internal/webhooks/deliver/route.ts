import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { deliverWebhook } from '@/lib/webhooks/deliver';
import type { DeliveryTask } from '@/lib/webhooks/types';

/**
 * POST /api/internal/webhooks/deliver — the webhooks queue's worker.
 *
 * Cloud Tasks (OIDC, the app SA) calls it once per attempt. 200 ends the task
 * (delivered, refused for good, or out of attempts); 503 asks for a retry on
 * the queue's backoff. See `src/lib/webhooks/deliver.ts` for which is which.
 */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let task: DeliveryTask;
  try {
    task = (await request.json()) as DeliveryTask;
  } catch {
    // error-reporting: log-only — a body we did not enqueue; 200 so it is not retried.
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }
  if (!task?.endpointId || !task?.event?.id || !task.event.type) {
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }

  try {
    const attempt = Number(request.headers.get('x-cloudtasks-taskretrycount') ?? '0') + 1;
    const result = await deliverWebhook(task, attempt);
    return NextResponse.json({ ok: true, outcome: result.outcome }, { status: result.retry ? 503 : 200 });
  } catch (error) {
    // Our own failure (Firestore, a bug): reported, and retried by Cloud Tasks.
    return serverErrorResponse(error, 'api.internal.webhooks.deliver', { endpointId: task.endpointId });
  }
}
