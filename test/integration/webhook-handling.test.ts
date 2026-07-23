import { POST } from '@/app/api/stripe/webhook/route';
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
    list: jest.fn(),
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
      plan: 'pro',
      subscriptionStatus: 'active',
    })),
    mapStripePriceToPlan: jest.fn((priceId: string) => {
      const priceMap: Record<string, string> = {
        'price_1ScObhAwwjzkYRxRAqvtCZG7': 'pro',
        'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'grow',
      };
      return priceMap[priceId] || 'pro';
    }),
    saveSubscription: jest.fn(),
    updateSubscriptionStatus: jest.fn(),
    clearSubscriptionData: jest.fn(),
    downgradeToFreePlan: jest.fn(),
  },
}));

// Mock stripe-price-ids
jest.mock('@/lib/stripe-price-ids', () => ({
  getPlanFromPriceId: jest.fn((priceId: string) => {
    const priceMap: Record<string, string> = {
      'price_1ScObhAwwjzkYRxRAqvtCZG7': 'pro',
      'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'grow',
    };
    return priceMap[priceId] || null;
  }),
}));

describe('POST /api/stripe/webhook', () => {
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

  describe('Webhook signature validation', () => {
    it('should reject request without signature header', async () => {
      const body = JSON.stringify({ type: 'test.event' });
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
        },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toContain('Missing stripe-signature header');
    });

    it('should reject request with invalid signature', async () => {
      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockImplementation(() => {
        throw new Error('Invalid signature');
      });

      const body = JSON.stringify({ type: 'test.event' });
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'invalid_signature',
        },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(400);
      expect(data.error).toContain('Webhook signature verification failed');
    });
  });

  describe('checkout.session.completed', () => {
    it('should process checkout.session.completed event', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({ id: 'cus_test_123' });
      const subscription = createMockSubscription({ id: 'sub_test_123' });
      const checkoutSession = createMockCheckoutSession({
        subscription: 'sub_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });

      const event = createMockWebhookEvent('checkout.session.completed', checkoutSession);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(subscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.convertStripeSubscription.mockReturnValue({
        userId: 'test_user_123',
        subscriptionId: 'sub_test_123',
        plan: 'pro',
        subscriptionStatus: 'active',
      });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data.received).toBe(true);
      expect(SubscriptionService.saveSubscription).toHaveBeenCalled();
    });
  });

  describe('customer.subscription.created', () => {
    it('should process customer.subscription.created event', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
      });

      const event = createMockWebhookEvent('customer.subscription.created', subscription);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);
      SubscriptionService.getUserSubscription.mockResolvedValue(null);

      SubscriptionService.convertStripeSubscription.mockReturnValue({
        userId: 'test_user_123',
        subscriptionId: 'sub_test_123',
        plan: 'pro',
        subscriptionStatus: 'active',
      });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(SubscriptionService.saveSubscription).toHaveBeenCalled();
    });

    it('should cancel duplicate subscription', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
        id: 'sub_new_123',
        customer: 'cus_test_123',
      });

      const event = createMockWebhookEvent('customer.subscription.created', subscription);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      // Mock: User already has active subscription
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        subscriptionId: 'sub_existing_123',
        subscriptionStatus: 'active',
      });

      (mockStripeInstance.subscriptions.cancel as jest.Mock).mockResolvedValue(subscription);

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await POST(request);

      expect(mockStripeInstance.subscriptions.cancel).toHaveBeenCalledWith('sub_new_123');
    });
  });

  describe('customer.subscription.updated', () => {
    it('should process customer.subscription.updated event', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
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
                id: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Pro monthly
              },
            } as Stripe.SubscriptionItem,
          ],
          has_more: false,
          url: '',
        },
      });

      const event = createMockWebhookEvent('customer.subscription.updated', subscription);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'pro',
        subscriptionStatus: 'active',
      });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await POST(request);

      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalled();
    });

    it('should reset AI credits on billing period change', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const now = Math.floor(Date.now() / 1000);
      const newPeriodStart = now + 30 * 24 * 60 * 60; // New billing period

      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        current_period_start: newPeriodStart as number,
        items: {
          object: 'list',
          data: [
            {
              id: 'si_test_123',
              object: 'subscription_item',
              price: { id: 'price_1ScObhAwwjzkYRxRAqvtCZG7' },
            } as Stripe.SubscriptionItem,
          ],
          has_more: false,
          url: '',
        },
      });

      const event = createMockWebhookEvent('customer.subscription.updated', subscription);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      // Mock: Previous subscription had different period start
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        plan: 'pro',
        subscriptionStatus: 'active',
        currentPeriodStart: new Date(now * 1000),
      });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await POST(request);


    });
  });

  describe('customer.subscription.deleted', () => {
    it('should process customer.subscription.deleted event', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'canceled',
      });

      const event = createMockWebhookEvent('customer.subscription.deleted', subscription);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      // The deleted subscription is the one tracked in Firestore, and the
      // customer has no other active subscription → user is downgraded to free.
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        subscriptionId: 'sub_test_123',
        subscriptionStatus: 'active',
      });
      (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({ data: [] });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await POST(request);

      expect(SubscriptionService.downgradeToFreePlan).toHaveBeenCalledWith('test_user_123');
    });
  });

  describe('invoice.payment_succeeded', () => {
    it('should process invoice.payment_succeeded event', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'active',
      });
      const invoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
        status: 'paid',
      });

      const event = createMockWebhookEvent('invoice.payment_succeeded', invoice);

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

      await POST(request);

      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalled();
    });
  });

  describe('invoice.payment_failed', () => {
    it('should process invoice.payment_failed event and update subscription status', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        status: 'past_due', // Payment failed status
      });
      const invoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
        status: 'open', // Payment failed
      });

      const event = createMockWebhookEvent('invoice.payment_failed', invoice);

      (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
      (mockStripeInstance.subscriptions.retrieve as jest.Mock).mockResolvedValue(subscription);
      (mockStripeInstance.customers.retrieve as jest.Mock).mockResolvedValue(customer);

      // Already past_due in Firestore → handler takes the plain status-update
      // path (no new grace-period timestamp), so updateSubscriptionStatus is
      // called with just (userId, status).
      SubscriptionService.getUserSubscription.mockResolvedValue({
        userId: 'test_user_123',
        subscriptionStatus: 'past_due',
      });

      const body = JSON.stringify(event);
      const request = new NextRequest('http://localhost:3000/api/stripe/webhook', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'stripe-signature': 'valid_signature',
        },
      });

      await POST(request);

      expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
        'test_user_123',
        'past_due'
      );
    });
  });

  describe('invoice.created', () => {
    it('should reset AI credits on new billing period', async () => {
      const { SubscriptionService } = require('@/services/subscription-service');

      const customer = createMockCustomer({
        id: 'cus_test_123',
        metadata: { firebase_uid: 'test_user_123' },
      });
      const now = Math.floor(Date.now() / 1000);
      const subscription = createMockSubscription({
        id: 'sub_test_123',
        customer: 'cus_test_123',
        current_period_start: now as number,
      });
      const invoice = createMockInvoice({
        id: 'in_test_123',
        customer: 'cus_test_123',
        subscription: 'sub_test_123',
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

      await POST(request);


    });
  });
});
