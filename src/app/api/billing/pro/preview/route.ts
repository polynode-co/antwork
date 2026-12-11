import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { hasPaidPro, isPaidPlan } from '@/lib/billing/entitlements';
import { previewPaidPlanChange } from '@/lib/billing/pro-subscription';
import { isPlanPriceConfigured } from '@/lib/billing/plans-price-ids';

/**
 * What a plan or billing-period switch would charge today, for the confirm
 * step. Body: `{ plan, interval }`. Answers `{ amountDue, currency, startsAt }`,
 * the amount in the currency's minor unit; a downgrade is 0 with `startsAt`,
 * the renewal it waits for. Changes nothing.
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
      // error-reporting: log-only — a missing body is answered as invalid below.
      () => null
    )) as { plan?: unknown; interval?: unknown } | null;
    if (!isPaidPlan(body?.plan) || (body?.interval !== 'month' && body?.interval !== 'year')) {
      return NextResponse.json({ error: 'plan and interval are required', code: 'invalid_request' }, { status: 400 });
    }
    if (!isPlanPriceConfigured(body.plan)) {
      return NextResponse.json(
        { error: 'This plan is not set up in this environment yet', code: 'plan_unavailable' },
        { status: 503 }
      );
    }

    const user = (await getAdminDb().collection('users').doc(userId).get()).data();
    if (!user || !hasPaidPro(user)) {
      return NextResponse.json(
        { error: 'There is no paid plan to switch', code: 'no_paid_plan' },
        { status: 409 }
      );
    }
    return NextResponse.json(await previewPaidPlanChange(user, body.plan, body.interval));
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.pro.preview', { distinctId: userId });
  }
}
