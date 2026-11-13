/**
 * E2E: the X credits checkout (`createXCreditsCheckout`) against Stripe test
 * mode on the SDK's pinned API version. Endive answers 400 to
 * `payment_method_types` on a Checkout Session, so this is the call that would
 * break if the checkout sent it.
 *
 * Writes a test user to dev Firestore and a customer to Stripe test mode, and
 * removes both. Run with: npm run test:e2e:all
 */
import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { createXCreditsCheckout } from '@/lib/billing/x-credits';

describe('X credits checkout (Stripe test mode)', () => {
  const userId = `e2e_xcredits_${Date.now()}`;
  let stripe: Stripe;
  const sessions: string[] = [];

  beforeAll(async () => {
    if (!process.env.STRIPE_SECRET_KEY?.startsWith('sk_test_') && !process.env.STRIPE_SECRET_KEY?.startsWith('rk_test_')) {
      throw new Error('A Stripe test-mode key is required for E2E tests');
    }
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
    // A comped plan with both X link posts and an X post ceiling, so both kinds are on sale.
    await getAdminDb().collection('users').doc(userId).set({
      uid: userId,
      email: `test_${userId}@example.com`,
      compPlan: 'scale',
      billingModel: 'plans',
      createdAt: new Date(),
    });
  });

  afterAll(async () => {
    for (const id of sessions) {
      try {
        await stripe.checkout.sessions.expire(id);
      } catch {
        // error-reporting: log-only — test cleanup, the session expires on its own in 24 h
      }
    }
    const user = (await getAdminDb().collection('users').doc(userId).get()).data();
    if (typeof user?.stripeCustomerId === 'string' && user.stripeCustomerId) {
      await stripe.customers.del(user.stripeCustomerId);
    }
    await getAdminDb().collection('users').doc(userId).delete();
  });

  it.each(['link', 'post'] as const)('opens a card-only payment checkout for %s credits', async (kind) => {
    const { url, sessionId } = await createXCreditsCheckout({ userId, userEmail: `test_${userId}@example.com`, kind, packs: 1 });
    sessions.push(sessionId);
    expect(url).toMatch(/^https:\/\/checkout\.stripe\.com\//);

    const session = await stripe.checkout.sessions.retrieve(sessionId);
    expect(session.mode).toBe('payment');
    expect(session.payment_method_types).toEqual(['card']);
    expect(session.amount_total).toBeGreaterThanOrEqual(500);
    expect(session.metadata?.firebase_uid).toBe(userId);
  });
});
