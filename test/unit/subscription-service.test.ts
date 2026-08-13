import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { createMockCustomer, createMockSubscription } from '../utils/stripe-helpers';
import Stripe from 'stripe';

describe('SubscriptionService', () => {
  describe('convertStripeSubscription', () => {
    it('should convert Stripe subscription to Firestore format correctly', async () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer({ id: 'cus_test_123' });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        status: 'active',
        current_period_start: Math.floor(Date.now() / 1000) as number,
        current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      });

      const result = await SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      expect(result.userId).toBe(userId);
      expect(result.stripeCustomerId).toBe('cus_test_123');
      expect(result.subscriptionId).toBe('sub_test_123');
      expect(result.subscriptionStatus).toBe('active');
      expect(result.currentPeriodStart).toBeInstanceOf(Date);
      expect(result.currentPeriodEnd).toBeInstanceOf(Date);
    });

    it('should handle trial period correctly', async () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer();
      const now = Math.floor(Date.now() / 1000);
      const trialEnd = now + 7 * 24 * 60 * 60; // 7 days from now
      
      const subscription = createMockSubscription({
        status: 'trialing',
        trial_end: trialEnd,
      });

      const result = await SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      expect(result.subscriptionStatus).toBe('trialing');
      expect(result.trialEnd).toBeInstanceOf(Date);
      expect(result.trialEnd?.getTime()).toBe(trialEnd * 1000);
    });

    it('should handle canceled subscription correctly', async () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer();
      const subscription = createMockSubscription({
        status: 'canceled',
        cancel_at_period_end: true,
      });

      const result = await SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      expect(result.subscriptionStatus).toBe('canceled');
      expect(result.cancelAtPeriodEnd).toBe(true);
    });

    it('should throw error when price ID is missing', async () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer();
      const subscription = createMockSubscription({
        items: {
          object: 'list',
          data: [],
          has_more: false,
          url: '',
        },
      } as unknown as Stripe.Subscription);

      // `.rejects`, because the method is async now — it awaits the report it
      // files when a price cannot be mapped. This case is different from an
      // unmappable price: a subscription with no price item at all is malformed
      // and there is nothing to grant a plan from, so it still throws.
      await expect(
        SubscriptionService.convertStripeSubscription(userId, customer, subscription)
      ).rejects.toThrow('No price ID found in subscription');
    });
  });

  describe('an unmappable price must never lose the subscription', () => {
    /**
     * This throws away money when it goes wrong, which is why it is pinned.
     *
     * `convertStripeSubscription` is called immediately before
     * `saveSubscription` in both `handleCheckoutCompleted` and
     * `handleSubscriptionCreated`. It used to throw when a price was missing
     * from `config/stripe/price-ids.*.json`, so the save never ran, the outer
     * catch swallowed it, the webhook still answered 200, Stripe never retried —
     * and a customer who had just paid got nothing, silently.
     *
     * A live subscription can sit on an archived price that is no longer in
     * config, such as a retired plan's price.
     */
    const UNMAPPED_PRICE = 'price_retired_example'

    function subscriptionOnUnmappedPrice() {
      const base = createMockSubscription({ id: 'sub_unmapped', status: 'active' })
      return {
        ...base,
        items: {
          object: 'list',
          has_more: false,
          url: '',
          data: [
            {
              price: { id: UNMAPPED_PRICE, product: 'prod_example' },
            },
          ],
        },
      } as unknown as Stripe.Subscription
    }

    it('returns a subscription instead of throwing', async () => {
      const result = await SubscriptionService.convertStripeSubscription(
        'user_paid',
        createMockCustomer({ id: 'cus_paid' }),
        subscriptionOnUnmappedPrice()
      )

      expect(result.subscriptionId).toBe('sub_unmapped')
      expect(result.subscriptionStatus).toBe('active')
    })

    it('grants the active paid tier rather than denying access', async () => {
      // Stripe says this person is paying for something we cannot name.
      // Denying entitlement is the worse of the two errors, and
      // `handleSubscriptionUpdated` already takes the same view.
      const result = await SubscriptionService.convertStripeSubscription(
        'user_paid',
        createMockCustomer({ id: 'cus_paid' }),
        subscriptionOnUnmappedPrice()
      )

      expect(result.plan).toBe('pro')
    })
  })

  describe('mapStripePriceToPlan', () => {
    // Single-tier pricing: only the two `pro` dev price IDs map to a plan.
    it('should map pro monthly price ID to pro plan', async () => {
      const priceId = 'price_1TFCJUAwwjzkYRxRJPZIH1U6'; // pro.monthly (dev)
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('pro');
    });

    it('should map pro yearly price ID to pro plan', async () => {
      const priceId = 'price_1TFXZzAwwjzkYRxRL61Ok352'; // pro.yearly (dev)
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('pro');
    });

    it('should return null for an unknown price ID', async () => {
      const plan = SubscriptionService.mapStripePriceToPlan('price_unknown');
      expect(plan).toBeNull();
    });

    it('should return null for a legacy multi-tier price ID', async () => {
      // Old starter/grow/scale IDs are no longer in config.
      const plan = SubscriptionService.mapStripePriceToPlan('price_1ScObhAwwjzkYRxRAqvtCZG7');
      expect(plan).toBeNull();
    });
  });

  describe('getSubscriptionLimits', () => {
    it('should return correct limits for free plan', async () => {
      const limits = SubscriptionService.getSubscriptionLimits('free');
      expect(limits.maxSocialAccounts).toBe(2);
    });

    it('should return correct limits for paid plan', async () => {
      const limits = SubscriptionService.getSubscriptionLimits('pro');
      expect(limits.maxSocialAccounts).toBeNull();
    });

  });
});
