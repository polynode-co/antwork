import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import {
  canBuyXCredits,
  createXCreditsCheckout,
  isXCreditKind,
  MAX_PACKS,
  X_CREDIT_KINDS,
  xCreditPack,
  xCreditsCurrency,
  XCreditsUnavailableError,
} from '@/lib/billing/x-credits';
import { xCreditPackPrice } from '@/lib/billing/currency';
import { countryCode } from '@/lib/consent-region';
import { xUsageForOwner } from '@/lib/posts/x-allowance';

/**
 * GET: where the signed-in user stands on X this billing cycle (`xUsageForOwner`)
 * and, per kind of X credit (`post`, `link`), whether they can buy it here and
 * one pack's size and price. POST `{ kind, packs }`: a Stripe Checkout for that
 * many packs of that kind (`link` when absent, as before X post credits);
 * answers `{ url }`. The path keeps its old name: Billing and the AI's links
 * already point here.
 */
export async function GET(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const doc = await getAdminDb().collection('users').doc(userId).get();
    const createdAtMs = doc.createTime ? doc.createTime.toMillis() : null;
    const usage = await xUsageForOwner(userId);
    // The currency the checkout below will charge, so the button quotes it (#3411).
    const currency = xCreditsCurrency(doc.data(), countryCode(request.headers.get('x-client-region')));
    const kinds = Object.fromEntries(
      X_CREDIT_KINDS.map((kind) => {
        const pack = xCreditPack(kind);
        return [
          kind,
          {
            canBuy: canBuyXCredits(kind, doc.data(), createdAtMs),
            pack: pack.credits,
            packUsd: pack.usd,
            packPrice: xCreditPackPrice(kind, currency),
          },
        ];
      })
    );
    return NextResponse.json({ usage, kinds, currency, maxPacks: MAX_PACKS });
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.x_link_credits.read', {
      distinctId: userId,
      body: { error: 'Failed to read X usage' },
    });
  }
}

export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body buys one pack of link credits.
      () => null
    )) as { packs?: unknown; kind?: unknown } | null;
    const packs = typeof body?.packs === 'number' ? body.packs : 1;
    const kind = isXCreditKind(body?.kind) ? body.kind : 'link';

    const userEmail = (await getAdminDb().collection('users').doc(userId).get()).data()?.email as string | undefined;
    if (!userEmail) {
      return NextResponse.json({ error: 'Add an email to your account first', code: 'no_email' }, { status: 409 });
    }
    const { url } = await createXCreditsCheckout({
      userId,
      userEmail,
      kind,
      packs,
      country: countryCode(request.headers.get('x-client-region')),
    });
    return NextResponse.json({ url });
  } catch (error) {
    if (error instanceof XCreditsUnavailableError) {
      // error-reporting: log-only — a refusal: Stripe not set up here, or a plan these credits buy nothing on.
      return NextResponse.json(
        { error: 'These X credits are not available on this account', code: error.reason },
        { status: error.reason === 'not_configured' ? 503 : 409 }
      );
    }
    return serverErrorResponse(error, 'api.billing.x_link_credits.checkout', {
      distinctId: userId,
      body: { error: 'Failed to start the checkout' },
    });
  }
}
