import { SubscriptionService, UserSubscription } from '@/services/subscription-service';
import { createMockCustomer, createMockSubscription } from '../utils/stripe-helpers';
import Stripe from 'stripe';

describe('SubscriptionService', () => {
  describe('convertStripeSubscription', () => {
    it('should convert Stripe subscription to Firestore format correctly', () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer({ id: 'cus_test_123' });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        status: 'active',
        current_period_start: Math.floor(Date.now() / 1000) as number,
        current_period_end: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
      });

      const result = SubscriptionService.convertStripeSubscription(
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

    it('should handle trial period correctly', () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer();
      const now = Math.floor(Date.now() / 1000);
      const trialEnd = now + 7 * 24 * 60 * 60; // 7 days from now
      
      const subscription = createMockSubscription({
        status: 'trialing',
        trial_end: trialEnd,
      });

      const result = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      expect(result.subscriptionStatus).toBe('trialing');
      expect(result.trialEnd).toBeInstanceOf(Date);
      expect(result.trialEnd?.getTime()).toBe(trialEnd * 1000);
    });

    it('should handle canceled subscription correctly', () => {
      const userId = 'test_user_123';
      const customer = createMockCustomer();
      const subscription = createMockSubscription({
        status: 'canceled',
        cancel_at_period_end: true,
      });

      const result = SubscriptionService.convertStripeSubscription(
        userId,
        customer,
        subscription
      );

      expect(result.subscriptionStatus).toBe('canceled');
      expect(result.cancelAtPeriodEnd).toBe(true);
    });

    it('should throw error when price ID is missing', () => {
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

      expect(() => {
        SubscriptionService.convertStripeSubscription(userId, customer, subscription);
      }).toThrow('No price ID found in subscription');
    });
  });

  describe('mapStripePriceToPlan', () => {
    // Single-tier pricing: only the two `pro` dev price IDs map to a plan.
    it('should map pro monthly price ID to pro plan', () => {
      const priceId = 'price_1TFCJUAwwjzkYRxRJPZIH1U6'; // pro.monthly (dev)
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('pro');
    });

    it('should map pro yearly price ID to pro plan', () => {
      const priceId = 'price_1TFXZzAwwjzkYRxRL61Ok352'; // pro.yearly (dev)
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('pro');
    });

    it('should return null for an unknown price ID', () => {
      const plan = SubscriptionService.mapStripePriceToPlan('price_unknown');
      expect(plan).toBeNull();
    });

    it('should return null for a legacy multi-tier price ID', () => {
      // Old starter/grow/scale IDs are no longer in config.
      const plan = SubscriptionService.mapStripePriceToPlan('price_1ScObhAwwjzkYRxRAqvtCZG7');
      expect(plan).toBeNull();
    });
  });

  describe('getSubscriptionLimits', () => {
    it('should return correct limits for free plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('free');
      expect(limits.maxSocialAccounts).toBe(2);
    });

    it('should return correct limits for paid plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('pro');
      expect(limits.maxSocialAccounts).toBeNull();
    });

  });
});
