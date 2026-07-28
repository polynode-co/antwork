/**
 * Subscription-update webhook integration tests.
 *
 * The old per-plan page-limit side effect (DatastoreLimitService) was removed,
 * so these assert the current observable effect of a
 * `customer.subscription.updated` webhook: the user's subscription status and
 * mapped plan are persisted via SubscriptionService.updateSubscriptionStatus.
 */

import { POST } from '@/app/api/stripe/webhook/route';
import { NextRequest } from 'next/server';
import {
  createMockWebhookEvent,
  createMockCustomer,
  createMockSubscription,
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
    updateSubscriptionStatus: jest.fn(),
    saveSubscription: jest.fn(),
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

describe('Workspace Limits Updates', () => {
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

  it('should persist the mapped plan when the subscription price changes', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Starter
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'pro',
      subscriptionStatus: 'active',
    });

    // Updated subscription: Pro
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

    // The mapped plan ('grow' per the price map) is written through with the status.
    expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
      'test_user_123',
      'active',
      expect.objectContaining({ plan: 'grow' })
    );
  });

  it('should persist the mapped plan on a downgrade price change', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Pro
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'grow',
      subscriptionStatus: 'active',
    });

    // Updated subscription: Starter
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
              id: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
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

    // The mapped plan ('pro' per the price map) is written through with the status.
    expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
      'test_user_123',
      'active',
      expect.objectContaining({ plan: 'pro' })
    );
  });

  it('should persist a trialing status with the mapped plan', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // No previous subscription
    SubscriptionService.getUserSubscription.mockResolvedValue(null);

    // New subscription: Starter with trial
    const subscription = createMockSubscription({
      id: 'sub_test_123',
      customer: 'cus_test_123',
      status: 'trialing',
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

    const event = createMockWebhookEvent('customer.subscription.updated', subscription);
    (mockStripeInstance.webhooks.constructEvent as jest.Mock).mockReturnValue(event);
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

    // Trialing status is persisted with the mapped plan.
    expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
      'test_user_123',
      'trialing',
      expect.objectContaining({ plan: 'pro' })
    );
  });

  it('should still persist the status when the plan is unchanged', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Starter
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'pro',
      subscriptionStatus: 'active',
    });

    // Updated subscription: Still Starter (no plan change)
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
              id: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly (same)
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

    // The webhook always persists the current status (with the unchanged plan);
    // there is no longer a separate "skip when plan unchanged" branch.
    expect(SubscriptionService.updateSubscriptionStatus).toHaveBeenCalledWith(
      'test_user_123',
      'active',
      expect.objectContaining({ plan: 'pro' })
    );
  });
});
