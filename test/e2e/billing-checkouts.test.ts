/**
 * E2E: the Pro plan checkout, the per-account checkout and the webhook route,
 * against Stripe test mode on the SDK's pinned API version. Run on every
 * Stripe SDK bump (#2850, #3346): these are the calls a new API version would
 * break, and `x-credits-checkout.test.ts` covers the third checkout.
 *
 * Writes test users to dev Firestore and customers to Stripe test mode, and
 * removes both. PostHog is stubbed out, so no funnel event leaves the run.
 * Run with: npm run test:e2e:all
 */
import Stripe from 'stripe';
import { NextRequest } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { createProCheckoutSession, PRO_PLAN_FLOW } from '@/lib/billing/pro-subscription';
import { createAccountCheckoutSession, ACCOUNT_BILLING_FLOW } from '@/lib/billing/account-subscription';
import { getPlanPriceId } from '@/lib/billing/plans-price-ids';
import { getAccountPriceId } from '@/lib/usage-price-ids';
import { POST as webhookPOST } from '@/app/api/stripe/webhook/route';

jest.mock('@/lib/posthog-server-client', () => ({
  getPostHogServerClient: () => null,
  __resetPostHogServerClientForTests: () => {},
}));

jest.setTimeout(60_000);

describe('Billing checkouts and webhook (Stripe test mode)', () => {
  const stamp = Date.now();
  const proUser = `e2e_pro_${stamp}`;
  const accountUser = `e2e_accounts_${stamp}`;
  let stripe: Stripe;
  const sessions: string[] = [];
  const startedAt = Math.floor(stamp / 1000) - 5;
  let accountSessionId = '';

  beforeAll(async () => {
    if (!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') && !process.env.STRIPE_SECRET_KEY?.startsWith('rk_test_')) {
      throw new Error('A Stripe test-mode key is required for E2E tests');
    }
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    for (const uid of [proUser, accountUser]) {
      await getAdminDb().collection('users').doc(uid).set({
        uid,
        email: `test_${uid}@example.com`,
        createdAt: new Date(),
      });
    }
  });

  afterAll(async () => {
    for (const id of sessions) {
      try {
        await stripe.checkout.sessions.expire(id);
      } catch {
        // error-reporting: log-only — test cleanup, already expired or expires on its own in 24 h
      }
    }
    for (const uid of [proUser, accountUser]) {
      const user = (await getAdminDb().collection('users').doc(uid).get()).data();
      if (typeof user?.stripeCustomerId === 'string' && user.stripeCustomerId) {
        await stripe.customers.del(user.stripeCustomerId);
      }
      await getAdminDb().collection('users').doc(uid).delete();
    }
  });

  it('opens a Pro subscription checkout on the Pro price', async () => {
    const { url, sessionId } = await createProCheckoutSession({
      userId: proUser,
      userEmail: `test_${proUser}@example.com`,
      plan: 'builder',
      interval: 'month',
    });
    expect(sessionId).toBeTruthy();
    sessions.push(sessionId!);
    expect(url).toMatch(/^https:\/\/checkout\.stripe\.com\//);

    const session = await stripe.checkout.sessions.retrieve(sessionId!, { expand: ['line_items'] });
    expect(session.mode).toBe('subscription');
    expect(session.metadata?.flow).toBe(PRO_PLAN_FLOW);
    expect(session.metadata?.firebase_uid).toBe(proUser);
    expect(session.line_items?.data.map((item) => item.price?.id)).toEqual([getPlanPriceId('builder', 'month')]);
  });

  it('opens a card-only per-account checkout for the accounts over the allowance', async () => {
    const { url, sessionId } = await createAccountCheckoutSession({
      userId: accountUser,
      userEmail: `test_${accountUser}@example.com`,
      pendingAccountIds: ['e2e_a', 'e2e_b', 'e2e_c'],
      workspaceId: 'e2e_workspace',
      platform: 'linkedin',
      trigger: 'account_select',
    });
    sessions.push(sessionId);
    accountSessionId = sessionId;
    expect(url).toMatch(/^https:\/\/checkout\.stripe\.com\//);

    const session = await stripe.checkout.sessions.retrieve(sessionId, { expand: ['line_items'] });
    expect(session.mode).toBe('subscription');
    expect(session.payment_method_types).toEqual(['card']);
    expect(session.metadata?.flow).toBe(ACCOUNT_BILLING_FLOW);
    const [item] = session.line_items?.data ?? [];
    expect(item?.price?.id).toBe(getAccountPriceId());
    expect(item?.quantity).toBeGreaterThanOrEqual(1);
  });

  it('verifies and processes a real checkout.session.expired event through the webhook route', async () => {
    expect(accountSessionId).toBeTruthy();
    await stripe.checkout.sessions.expire(accountSessionId);

    // Stripe writes the event a moment after the call.
    let event: Stripe.Event | undefined;
    for (let attempt = 0; attempt < 15 && !event; attempt++) {
      const page = await stripe.events.list({ type: 'checkout.session.expired', created: { gte: startedAt }, limit: 100 });
      event = page.data.find((e) => (e.data.object as Stripe.Checkout.Session).id === accountSessionId);
      if (!event) await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    expect(event).toBeDefined();

    // A secret of the test's own, so no real endpoint's secret is involved.
    const secret = 'whsec_e2e_billing_checkouts';
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    try {
      const payload = JSON.stringify(event);
      const post = (signature: string) =>
        webhookPOST(
          new NextRequest('https://app.test/api/stripe/webhook', {
            method: 'POST',
            body: payload,
            headers: { 'stripe-signature': signature },
          })
        );

      const forged = await post(stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_wrong' }));
      expect(forged.status).toBe(400);

      const signed = await post(stripe.webhooks.generateTestHeaderString({ payload, secret }));
      expect(signed.status).toBe(200);
      expect(await signed.json()).toEqual({ received: true });
    } finally {
      if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = previous;
    }
  });
});
