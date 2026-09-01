import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { TESTIMONIALS_COLLECTION } from '@/lib/testimonials';

/**
 * Approve, un-approve or delete one testimonial. Requires `ADMIN_API_TOKEN`.
 *
 * Approval is a POST behind a token rather than a one-click link in the
 * notification email, and that is deliberate: approval is the only gate between
 * a stranger's text and the landing page, and mail scanners routinely prefetch
 * links. A GET that publishes would hand that decision to a link crawler.
 */

export const dynamic = 'force-dynamic';

type Action = 'approve' | 'unapprove' | 'delete';

const ACTIONS = new Set<string>(['approve', 'unapprove', 'delete']);

export async function POST(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { id } = await props.params;

  let action: string;
  try {
    action = String(((await request.json()) as { action?: unknown })?.action ?? '');
  } catch {
    // error-reporting: log-only — a malformed body on an operator endpoint is
    // a bad curl, not a defect. Nothing here would change on our side.
    return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
  }

  if (!ACTIONS.has(action)) {
    return NextResponse.json(
      { error: 'invalid_action', allowed: [...ACTIONS] },
      { status: 400 }
    );
  }

  try {
    const ref = getAdminDb().collection(TESTIMONIALS_COLLECTION).doc(id);
    const snapshot = await ref.get();
    if (!snapshot.exists) {
      return NextResponse.json({ error: 'not_found' }, { status: 404 });
    }

    switch (action as Action) {
      case 'approve':
        await ref.update({ approved: true, approvedAt: new Date() });
        break;
      case 'unapprove':
        await ref.update({ approved: false, approvedAt: null });
        break;
      case 'delete':
        await ref.delete();
        break;
    }

    return NextResponse.json({ ok: true, id, action });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.testimonials.update', {
      body: { error: 'update_failed' },
      fingerprint: 'testimonial:admin_update_failed',
      action,
    });
  }
}
