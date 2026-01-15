/**
 * Complete Subscription Lifecycle Integration Tests
 * 
 * These tests use mocks to simulate the complete subscription lifecycle
 * without requiring actual Stripe API calls, making them fully automated.
 */

import { POST as WebhookPOST } from '@/app/api/stripe/webhook/route';
import { NextRequest } from 'next/server';
import {
  createMockWebhookEvent,
  createMockCustomer,
  createMockSubscription,
  createMockCheckoutSession,
  createMockInvoice,
} from '../utils/stripe-helpers';
import Stripe from 'stripe';

// Create a shared mock instance that will be reused
const mockStripeInstance = {
  webhooks: {
    constructEvent: jest.fn(),
  },
  customers: {
    retrieve: jest.fn(),
  },
  subscriptions: {
    retrieve: jest.fn(),
    cancel: jest.fn(),
    update: jest.fn(),
  },
};

// Mock Stripe to return the same instance every time
jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => mockStripeInstance);
});

// Mock SubscriptionService
jest.mock('@/services/subscription-service', () => ({
  SubscriptionService: {
    getUserSubscription: jest.fn(),
    convertStripeSubscription: jest.fn(() => ({
      userId: 'test_user_123',
      subscriptionId: 'sub_test_123',
      plan: 'starter',
      subscriptionStatus: 'active',
    })),
    mapStripePriceToPlan: jest.fn((priceId: string) => {
      const priceMap: Record<string, string> = {
        'price_1ScObhAwwjzkYRxRAqvtCZG7': 'starter',
        'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'growth',
      };
      return priceMap[priceId] || 'starter';
    }),
    saveSubscription: jest.fn(),
    updateSubscriptionStatus: jest.fn(),
    clearSubscriptionData: jest.fn(),
    resetAICredits: jest.fn(),
  },
}));

// Mock DatastoreLimitService
jest.mock('@/services/datastore-limit-service', () => ({
  DatastoreLimitService: {
    updatePageLimitsForUser: jest.fn(),
  },
}));

// Mock stripe-price-ids
jest.mock('@/lib/stripe-price-ids', () => ({
  getPlanFromPriceId: jest.fn((priceId: string) => {
    const priceMap: Record<string, string> = {
      'price_1ScObhAwwjzkYRxRAqvtCZG7': 'starter',
      'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'growth',
    };
    return priceMap[priceId] || null;
  }),
}));

describe('Complete Subscription Lifecycle', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      STRIPE_SECRET_KEY: 'sk_test_mock_key',
      STRIPE_WEBHOOK_SECRET: 'whsec_test_secret',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
  });

  describe('New Customer → Trial → Active Subscription', () => {
    it('should handle complete flow: checkout → trial → conversion → active', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Step 1: Checkout completed (trial starts)
      const trialSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'trialing',
        trial_end: Math.floor(Date.now() / 1000) + 7 * 24 * 60 * 60, // 7 days
      });

      const checkoutSession = createMockCheckoutSession({
        subscription: 'sub_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const checkoutEvent = createMockWebhookEvent('checkout.session.completed', checkoutSession);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(checkoutEvent);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(trialSubscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.convertStripeSubscription.mockReturnValue({
        userId: 'test_user_123',
        subscriptionId: 'sub_test_123',
        plan: 'starter',
        subscriptionStatus: 'trialing',
        trialEnd: new Date(trialSubscription.trial_end! * 1000),
      });

      const checkoutBody = JSON.stringify(checkoutEvent);
      const checkoutRequest = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: checkoutBody,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(checkoutRequest);
      expect(SubscriptionService.saveSubscription).toHaveBeenCalled();

      // Step 2: Trial ends, subscription becomes active
      const activeSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
        trial_end: null,
      });

      const updateEvent = createMockWebhookEvent('customer.subscription.updated', activeSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(updateEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'starter',
        subscriptionStatus: 'trialing',
      });

      const updateBody = JSON.stringify(updateEvent);
      const updateRequest = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: updateBody,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(updateRequest);
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'active',
        expect.any(Object)
      );
    });
  });

  describe('Plan Upgrade Flow', () => {
    it('should handle upgrade: starter → growth with proration', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');
      const { DatastoreLimitService } = require('@/services/datastore-limit-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Initial subscription: Starter
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'starter',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(),
      });

      // Updated subscription: Growth (upgrade)
      const upgradedSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
        items: {
          object: 'list',
          data: [
            {
              id: 'si_test_123',
              object: 'subscription_item',
              price: {
                id: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Growth monthly
              },
            } as Stripe.SubscriptionItem,
          ],
          has_more: false,
          url: '',
        },
      });

      const updateEvent = createMockWebhookEvent('customer.subscription.updated', upgradedSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(updateEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(updateEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);

      // Verify plan updated
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalled();
      // Verify workspace limits updated
      expect(DatastoreLimitService.updatePageLimitsForUser).toHaveBeenCalledWith(
        'test_user_123',
        'growth',
        false
      );
    });
  });

  describe('Plan Downgrade Flow', () => {
    it('should handle downgrade: growth → starter with scheduled change', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');
      const { DatastoreLimitService } = require('@/services/datastore-limit-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Initial subscription: Growth
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'growth',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(),
      });

      // Updated subscription: Starter (downgrade)
      const downgradedSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
        cancel_at_period_end: false, // Immediate downgrade
        items: {
          object: 'list',
          data: [
            {
              id: 'si_test_123',
              object: 'subscription_item',
              price: {
                id: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
              },
            } as Stripe.SubscriptionItem,
          ],
          has_more: false,
          url: '',
        },
      });

      const updateEvent = createMockWebhookEvent('customer.subscription.updated', downgradedSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(updateEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(updateEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);

      // Verify plan updated to starter
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalled();
      // Verify workspace limits updated
      expect(DatastoreLimitService.updatePageLimitsForUser).toHaveBeenCalledWith(
        'test_user_123',
        'starter',
        false
      );
    });

    it('should handle scheduled downgrade at period end', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Subscription scheduled for cancellation at period end
      const scheduledSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
        cancel_at_period_end: true, // Scheduled for cancellation
        items: {
          object: 'list',
          data: [
            {
              id: 'si_test_123',
              object: 'subscription_item',
              price: {
                id: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter (downgrade)
              },
            } as Stripe.SubscriptionItem,
          ],
          has_more: false,
          url: '',
        },
      });

      const updateEvent = createMockWebhookEvent('customer.subscription.updated', scheduledSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(updateEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'growth',
        subscriptionStatus: 'active',
      });

      const body = JSON.stringify(updateEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);

      // Verify subscription still active but scheduled for cancellation
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'active',
        expect.any(Object)
      );
    });
  });

  describe('Payment Failure and Retry Flow', () => {
    it('should handle payment failure → retry → success', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Step 1: Payment fails
      const pastDueSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'past_due',
      });

      const failedInvoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
        status: 'open', // Payment failed
      });

      const failureEvent = createMockWebhookEvent('invoice.payment_failed', failedInvoice);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(failureEvent);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(pastDueSubscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const failureBody = JSON.stringify(failureEvent);
      const failureRequest = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: failureBody,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(failureRequest);
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'past_due'
      );

      // Step 2: Payment succeeds on retry
      const activeSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
      });

      const succeededInvoice = createMockInvoice({
        id: 'in_test_124',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
        status: 'paid',
      });

      const successEvent = createMockWebhookEvent('invoice.payment_succeeded', succeededInvoice);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(successEvent);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(activeSubscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const successBody = JSON.stringify(successEvent);
      const successRequest = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body: successBody,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(successRequest);
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'active'
      );
    });

    it('should handle payment failure → eventual cancellation', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Multiple payment failures lead to cancellation
      const canceledSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'canceled',
      });

      const deleteEvent = createMockWebhookEvent('customer.subscription.deleted', canceledSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(deleteEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(deleteEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'canceled'
      );
    });
  });

  describe('Cancellation Flow', () => {
    it('should handle immediate cancellation', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const canceledSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'canceled',
        canceled_at: Math.floor(Date.now() / 1000),
      });

      const deleteEvent = createMockWebhookEvent('customer.subscription.deleted', canceledSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(deleteEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(deleteEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'canceled'
      );
    });

    it('should handle end-of-period cancellation', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      // Subscription scheduled for cancellation
      const scheduledSubscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
        cancel_at_period_end: true,
      });

      const updateEvent = createMockWebhookEvent('customer.subscription.updated', scheduledSubscription);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(updateEvent);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'starter',
        subscriptionStatus: 'active',
      });

      const body = JSON.stringify(updateEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      
      // Verify subscription still active but cancellation scheduled
      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalled();
    });
  });

  describe('AI Credits Management', () => {
    it('should reset AI credits at billing period start', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const now = Math.floor(Date.now() / 1000);
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        current_period_start: now,
      });

      const invoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123' as string,
        period_start: now, // Matches subscription period start
      });

      const event = createMockWebhookEvent('invoice.created', invoice);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(subscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      expect(SubscriptionService.resetAICredits).toHaveBeenCalledWith('test_user_123');
    });

    it('should NOT reset AI credits for mid-period invoice', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const now = Math.floor(Date.now() / 1000);
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        current_period_start: now,
      });

      // Invoice created mid-period (e.g., for upgrade proration)
      const invoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
        period_start: now + 86400, // 1 day after period start (mid-period)
      });

      const event = createMockWebhookEvent('invoice.created', invoice);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(subscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      // Should NOT reset credits (period doesn't match)
      expect(SubscriptionService.resetAICredits).not.toHaveBeenCalled();
    });
  });

  describe('Customer Deletion', () => {
    it('should clear subscription data when customer is deleted', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const deleteEvent = createMockWebhookEvent('customer.deleted', customer);
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(deleteEvent);

      const body = JSON.stringify(deleteEvent);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await WebhookPOST(request);
      expect(SubscriptionService.clearSubscriptionData).toHaveBeenCalledWith('test_user_123');
    });
  });
});
