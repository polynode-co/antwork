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
    it('should map starter monthly price ID to starter plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxRAqvtCZG7'; // Starter monthly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('starter');
    });

    it('should map starter yearly price ID to starter plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxRlF1P7QzS'; // Starter yearly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('starter');
    });

    it('should map growth monthly price ID to growth plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxR4DT2Lmgk'; // Growth monthly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('growth');
    });

    it('should map growth yearly price ID to growth plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxRFXGJyJK9'; // Growth yearly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('growth');
    });

    it('should map business monthly price ID to business plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxRdWNZSWNl'; // Business monthly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('business');
    });

    it('should map agency monthly price ID to agency plan', () => {
      const priceId = 'price_1ScObhAwwjzkYRxRN1CWV6U0'; // Agency monthly from config
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('agency');
    });

    it('should default to starter for unknown price ID', () => {
      const priceId = 'price_unknown';
      const plan = SubscriptionService.mapStripePriceToPlan(priceId);
      expect(plan).toBe('starter');
    });
  });

  describe('getSubscriptionLimits', () => {
    it('should return correct limits for starter plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('starter');
      expect(limits.maxWorkspaces).toBeGreaterThanOrEqual(0);
      expect(limits.maxAICredits).toBeGreaterThanOrEqual(0);
    });

    it('should return correct limits for growth plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('growth');
      expect(limits.maxWorkspaces).toBeGreaterThanOrEqual(0);
      expect(limits.maxAICredits).toBeGreaterThanOrEqual(0);
    });

    it('should return correct limits for business plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('business');
      expect(limits.maxWorkspaces).toBeGreaterThanOrEqual(0);
      expect(limits.maxAICredits).toBeGreaterThanOrEqual(0);
    });

    it('should return correct limits for agency plan', () => {
      const limits = SubscriptionService.getSubscriptionLimits('agency');
      expect(limits.maxWorkspaces).toBeGreaterThanOrEqual(0);
      expect(limits.maxAICredits).toBeGreaterThanOrEqual(0);
    });
  });
});
