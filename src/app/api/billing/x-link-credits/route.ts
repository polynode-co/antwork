import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { PLANS } from '@/lib/billing/entitlements';
import {
  canBuyXLinkCredits,
  createXLinkCreditsCheckout,
  MAX_PACKS,
  XLinkCreditsUnavailableError,
} from '@/lib/billing/x-link-credits';
import { xUsageForOwner } from '@/lib/posts/x-allowance';

/**
 * GET: where the signed-in user stands on X this billing cycle (`xUsageForOwner`)
 * and whether they can buy X link credits here. POST `{ packs }`: a Stripe
 * Checkout for that many packs; answers `{ url }`.
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const doc = await getAdminDb().collection('users').doc(userId).get();
    const usage = await xUsageForOwner(userId);
    return NextResponse.json({
      usage,
      canBuy: canBuyXLinkCredits(doc.data(), doc.createTime ? doc.createTime.toMillis() : null),
      pack: PLANS.xLinkCredits.pack,
      packUsd: PLANS.xLinkCredits.usd,
      maxPacks: MAX_PACKS,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.x_link_credits.read', {
      distinctId: userId,
      body: { error: 'Failed to read X usage' },
    });
  }
}

export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body buys one pack.
      () => null
    )) as { packs?: unknown } | null;
    const packs = typeof body?.packs === 'number' ? body.packs : 1;

    const userEmail = (await getAdminDb().collection('users').doc(userId).get()).data()?.email as string | undefined;
    if (!userEmail) {
      return NextResponse.json({ error: 'Add an email to your account first', code: 'no_email' }, { status: 409 });
    }
    const { url } = await createXLinkCreditsCheckout({ userId, userEmail, packs });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof XLinkCreditsUnavailableError) {
      // error-reporting: log-only — a refusal: no price here yet, or a plan with no X links.
      return NextResponse.json(
        { error: 'X link credits are not available on this account', code: error.reason },
        { status: error.reason === 'not_configured' ? 503 : 409 }
      );
    }
    return serverErrorResponse(error, 'api.billing.x_link_credits.checkout', {
      distinctId: userId,
      body: { error: 'Failed to start the checkout' },
    });
  }
}
