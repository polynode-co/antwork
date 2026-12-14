import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { verifyCardUpdateToken } from '@/lib/billing/card-update-token';
import { getAdminDb } from '@/lib/firebase-admin';
import { limitByIp } from '@/lib/ip-rate-limit';
import { rateLimit } from '@/lib/rate-limit';
import { reportServerError } from '@/lib/server-error-reporting';
import { getPortalConfigId } from '@/lib/stripe-portal-config-ids';
import { retryStripeCall } from '@/lib/stripe-retry';
import { log } from '@/lib/log';

export const dynamic = 'force-dynamic';

/** Per IP: a person retrying a link, not a scan for tokens. */
const IP_LIMIT = { count: 20, windowMs: 10 * 60_000 };
/** Per customer: each open makes a Stripe session. */
const USER_LIMIT = { count: 10, windowMs: 60 * 60_000 };

function appUrl(): string {
  return (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
}

/**
 * Plan & billing, behind the normal sign-in: where a link that cannot open the
 * card form sends the reader, so it never ends on an error page.
 */
function toBillingPage(): NextResponse {
  return NextResponse.redirect(`${appUrl()}/billing`, 303);
}

/**
 * GET `?t=<token>`: the failed-payment email's button and the MCP billing
 * notice's link (`billing/card-update-token.ts`). Opens Stripe's own page for
 * the customer the token names, with no Antwork sign-in: the open invoice's
 * hosted page while a renewal is unpaid (a new card there pays it at once),
 * otherwise Stripe's card form (a customer portal session on the
 * `payment_method_update` flow).
 *
 * The token is the only input: the customer comes from that user's document,
 * nothing else in the request is read, and nothing about the account is
 * answered to the browser except the redirect. An invalid, expired or forged
 * token, or a user with no Stripe customer, goes to `/billing` instead.
 */
export async function GET(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;

  const limited = limitByIp(request.headers, 'billing-update-card', IP_LIMIT);
  if (limited) return limited;

  const claims = verifyCardUpdateToken(request.nextUrl.searchParams.get('t'));
  if (!claims) {
    log.info('billing.update_card: invalid or expired link');
    return toBillingPage();
  }
  const userId = claims.uid;
  if (!rateLimit(`billing-update-card:${userId}`, USER_LIMIT.count, USER_LIMIT.windowMs).allowed) {
    return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  }

  try {
    const secretKey = stripeSecretKey();
    if (!secretKey) return toBillingPage();
    const user = (await getAdminDb().collection('users').doc(userId).get()).data();
    const customerId = user?.stripeCustomerId;
    if (typeof customerId !== 'string' || !customerId) {
      log.info('billing.update_card: no Stripe customer');
      return toBillingPage();
    }

    const stripe = new Stripe(secretKey, { apiVersion: '2026-11-18.endive' });

    // A renewal still unpaid: its own Stripe page, where the new card pays it
    // at once. Saving a card in the portal does not by itself pay the invoice,
    // and the plan's grace can end before Stripe's next retry.
    const open = await retryStripeCall(() =>
      stripe.invoices.list({ customer: customerId, status: 'open', limit: 10 })
    );
    const unpaid = open.data.find((invoice) => Boolean(invoice.hosted_invoice_url && invoice.amount_remaining > 0));
    if (unpaid?.hosted_invoice_url) return NextResponse.redirect(unpaid.hosted_invoice_url, 303);

    const portalConfigId = getPortalConfigId();
    const params: Stripe.BillingPortal.SessionCreateParams = {
      customer: customerId,
      return_url: `${appUrl()}/billing`,
      flow_data: { type: 'payment_method_update' },
      ...(portalConfigId ? { configuration: portalConfigId } : {}),
    };
    const session = await retryStripeCall(() => stripe.billingPortal.sessions.create(params));
    return NextResponse.redirect(session.url, 303);
  } catch (error) {
    // A valid link that could not open Stripe's form is ours to fix; the
    // reader still lands where they can sign in and update it.
    await reportServerError(error, 'api.billing.update_card', { distinctId: userId });
    return toBillingPage();
  }
}
