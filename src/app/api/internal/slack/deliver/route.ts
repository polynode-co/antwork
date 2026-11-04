import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { deliverSlack } from '@/lib/slack/deliver';
import type { SlackTask } from '@/lib/slack/types';

/**
 * POST /api/internal/slack/deliver — one Slack message, from the webhooks
 * queue (queued by `queueSlack` in `src/lib/slack/deliver.ts`). It sends a
 * message; it never schedules or commits a post.
 *
 * Cloud Tasks (OIDC, the app SA) calls it once per attempt. 200 ends the task
 * (posted, nothing to say, or given up); 503 asks for a retry on the queue's
 * backoff. See `src/lib/slack/deliver.ts` for which is which.
 */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let task: SlackTask;
  try {
    task = (await request.json()) as SlackTask;
  } catch {
    // error-reporting: log-only — a body we did not enqueue; 200 so it is not retried.
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }
  if (!task?.workspaceId || !task.kind) return NextResponse.json({ ok: false, error: 'invalid_body' });

  try {
    const attempt = Number(request.headers.get('x-cloudtasks-taskretrycount') ?? '0') + 1;
    const result = await deliverSlack(task, attempt);
    return NextResponse.json({ ok: true, outcome: result.outcome }, { status: result.retry ? 503 : 200 });
  } catch (error) {
    // Our own failure (Firestore, a bug): reported, and retried by Cloud Tasks.
    return serverErrorResponse(error, 'api.internal.slack.deliver', { workspaceId: task.workspaceId });
  }
}
