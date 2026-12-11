import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { hasPaidPro } from '@/lib/billing/entitlements';
import { setPaidPlanCancellation } from '@/lib/billing/pro-subscription';

/**
 * Move to Free at the end of the paid period, or take that back. Body:
 * `{ resume?: boolean }`. The plan page's "Move to Free" and "Keep my plan".
 */
export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body means cancel.
      () => null
    )) as { resume?: unknown } | null;

    const user = (await getAdminDb().collection('users').doc(userId).get()).data();
    if (!user || !hasPaidPro(user)) {
      return NextResponse.json(
        { error: 'There is no paid plan to change', code: 'no_paid_plan' },
        { status: 409 }
      );
    }

    await setPaidPlanCancellation(userId, user, body?.resume !== true);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.pro.cancel', { distinctId: userId });
  }
}
