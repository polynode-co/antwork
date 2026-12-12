import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getBillingModel } from '@/lib/billing/billing-model';
import { AlreadyOnProError, CompedPlanError, createProCheckoutSession } from '@/lib/billing/pro-subscription';
import { arePlansPricesConfigured, isPlanPriceConfigured } from '@/lib/billing/plans-price-ids';
import { parsePaidPlan } from '@/lib/billing/entitlements';
import { linkPlacement } from '@/lib/billing/offer-placement';
import { currencyForCountry } from '@/lib/billing/currency';
import { countryCode } from '@/lib/consent-region';

/**
 * A Stripe card error (declined, insufficient funds, expired…). `rawType` is
 * the API's own `card_error`; the library's `type` is not reliable for it (an
 * `error_if_incomplete` decline arrives as a `StripeAPIError`).
 */
function isCardDeclined(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const e = error as { type?: unknown; rawType?: unknown };
  return e.rawType === 'card_error' || e.type === 'StripeCardError';
}

/**
 * Start a paid plan (Free / Pro / Business / Scale / Agency plans). Body: `{ plan:
 * 'pro' | 'business' | 'scale' | 'agency' ('builder' still accepted), interval: 'month' | 'year', returnPath?
 * }`. Answers `{ url }` for the browser to follow: Stripe Checkout, or, for someone already paying,
 * the return page once their plan has been switched in place.
 */
export async function POST(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    const userId = authResult.userId;

    const body = (await request.json().catch(
      // error-reporting: log-only — a missing body means the monthly default.
      () => null
    )) as { plan?: unknown; interval?: unknown; returnPath?: unknown; promo?: unknown; campaign?: unknown; placement?: unknown } | null;
    // Pro is the default: it is the plan the trial gives.
    const plan = parsePaidPlan(body?.plan) ?? 'builder';
    const interval = body?.interval === 'year' ? 'year' : 'month';
    // Same-origin paths only, so the success URL cannot be pointed elsewhere.
    const returnPath =
      typeof body?.returnPath === 'string' && /^\/[A-Za-z0-9/_-]*$/.test(body.returnPath)
        ? body.returnPath
        : undefined;

    // A promotion code from a personal link; Stripe decides if it applies.
    const promoCode =
      typeof body?.promo === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(body.promo) ? body.promo : undefined;

    // The `utm_campaign` behind this visit (an email's, an ad's), for the
    // `pro_checkout_started` event only.
    const campaign =
      typeof body?.campaign === 'string' && /^[A-Za-z0-9_.-]{1,100}$/.test(body.campaign.trim())
        ? body.campaign.trim().toLowerCase()
        : undefined;
    // Where the link that opened this checkout was shown (`offer-placement.ts`), for `trial_offer_clicked`.
    const placement = linkPlacement(body?.placement) ?? undefined;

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
    // A plan added after the others (Agency) can be on sale before its prices
    // exist in an environment; refuse it rather than fail inside Stripe.
    if (!isPlanPriceConfigured(plan)) {
      return NextResponse.json(
        { error: 'This plan is not set up in this environment yet', code: 'plan_unavailable' },
        { status: 503 }
      );
    }

    // The account's own email, and for an account whose document is not
    // written yet (a sign-up seconds ago, #3097) the verified one on the
    // sign-in token, which is what that document is about to hold.
    const storedEmail = (await getAdminDb().collection('users').doc(userId).get()).data()?.email as
      | string
      | undefined;
    const tokenEmail = authResult.decodedToken?.email;
    const userEmail = storedEmail || (typeof tokenEmail === 'string' && tokenEmail ? tokenEmail : undefined);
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
      promoCode,
      campaign,
      placement,
      // What the pages showed them, from the same load-balancer country (#3411).
      currency: currencyForCountry(countryCode(request.headers.get('x-client-region'))),
    });
    return NextResponse.json({ url });
  } catch (error) {
    // A switch the card could not pay for: Stripe refused it, nothing changed.
    // A product outcome (the card), not a defect, so no error report.
    if (isCardDeclined(error)) {
      return NextResponse.json(
        { error: 'Your card was declined, so your plan has not changed', code: 'card_declined' },
        { status: 402 }
      );
    }
    if (error instanceof AlreadyOnProError) {
      return NextResponse.json({ error: 'You are already on this plan', code: 'already_pro' }, { status: 409 });
    }
    if (error instanceof CompedPlanError || (error as Error | null)?.name === 'CompedPlanError') {
      return NextResponse.json(
        { error: 'Your plan is on the house, so there is nothing to buy', code: 'comped' },
        { status: 409 }
      );
    }
    return serverErrorResponse(error, 'api.billing.pro.checkout');
  }
}
