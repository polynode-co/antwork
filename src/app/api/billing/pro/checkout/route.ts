import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getBillingModel } from '@/lib/billing/billing-model';
import { AlreadyOnProError, createProCheckoutSession } from '@/lib/billing/pro-subscription';
import { arePlansPricesConfigured } from '@/lib/billing/plans-price-ids';
import { isPaidPlan } from '@/lib/billing/entitlements';

/**
 * Start a paid plan (Free / Builder / Business plans). Body: `{ plan: 'builder'
 * | 'business', interval: 'month' | 'year', returnPath? }`. Answers `{ url }`
 * for the browser to follow: Stripe Checkout, or, for someone already paying,
 * the return page once their plan has been switched in place.
 */
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    const userId = authResult.userId;

    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body means the monthly default.
      () => null
    )) as { plan?: unknown; interval?: unknown; returnPath?: unknown } | null;
    // Builder is the default: it is the plan the trial gives.
    const plan = isPaidPlan(body?.plan) ? body.plan : 'builder';
    const interval = body?.interval === 'year' ? 'year' : 'month';
    // Same-origin paths only, so the success URL cannot be pointed elsewhere.
    const returnPath =
      typeof body?.returnPath === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(body.returnPath)
        ? body.returnPath
        : undefined;

    if ((await getBillingModel(userId)) !== 'plans') {
      return NextResponse.json(
        { error: 'These plans are not available on this account', code: 'pro_not_available' },
        { status: 409 }
      );
    }
    if (!arePlansPricesConfigured()) {
      return NextResponse.json(
        { error: 'Paid plans are not set up in this environment yet', code: 'pro_unavailable' },
        { status: 503 }
      );
    }

    const userEmail = (await getAdminDb().collection('users').doc(userId).get()).data()?.email as
      | string
      | undefined;
    if (!userEmail) {
      return NextResponse.json(
        { error: 'Add an email to your account before upgrading', code: 'pro_no_email' },
        { status: 409 }
      );
    }

    const { url } = await createProCheckoutSession({
      userId,
      userEmail,
      plan,
      interval,
      returnPath,
    });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof AlreadyOnProError) {
      return NextResponse.json({ error: 'You are already on this plan', code: 'already_pro' }, { status: 409 });
    }
    return serverErrorResponse(error, 'api.billing.pro.checkout');
  }
}
