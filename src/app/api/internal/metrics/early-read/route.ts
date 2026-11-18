import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { isDocumentId } from '@/lib/firestore-ids';
import { earlyReadNow } from '@/lib/services/metrics-refresh-service';
import { log } from '@/lib/log';

/**
 * POST /api/internal/metrics/early-read: one early read of a just-published post.
 *
 * Cloud Tasks (OIDC, the app SA) calls it 15 minutes, 1 hour and 3 hours after
 * a post publishes (`queueEarlyReads`). Always 200: the read is an extra on top
 * of the schedule, so a failure is logged and left to the next read rather
 * than retried eight times against a network that just refused it.
 */
export async function POST(request: NextRequest) {
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let postId: unknown;
  try {
    postId = ((await request.json()) as { postId?: unknown })?.postId;
  } catch {
    // error-reporting: log-only — a body we did not enqueue; 200 so it is not retried.
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }
  if (typeof postId !== 'string' || !isDocumentId(postId)) {
    return NextResponse.json({ ok: false, error: 'invalid_body' });
  }

  try {
    const outcome = await earlyReadNow(postId);
    log.info('early metrics read', { job: 'metrics_early_read', postId, outcome });
    return NextResponse.json({ ok: true, outcome });
  } catch (error) {
    // error-reporting: log-only — an extra read on top of the schedule; the
    // post is read on view and at the next tick
    log.warn('early metrics read failed', {
      job: 'metrics_early_read',
      postId,
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ ok: false, error: 'read_failed' });
  }
}
