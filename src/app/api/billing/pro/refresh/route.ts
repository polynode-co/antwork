import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getBillingModel } from '@/lib/billing/billing-model';
import { refreshProSubscription } from '@/lib/billing/pro-subscription';

/**
 * Mirror the caller's plan subscription from Stripe now, rather than when the
 * webhook arrives. Called by the plan page on load. Answers `{ found, live }`:
 * a plan subscription was mirrored, and it is one in force.
 */
export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    if ((await getBillingModel(userId)) !== 'plans') return NextResponse.json({ found: false, live: false });
    return NextResponse.json(await refreshProSubscription(userId));
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.pro.refresh', { distinctId: userId });
  }
}
