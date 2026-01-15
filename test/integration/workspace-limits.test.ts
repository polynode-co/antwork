/**
 * Workspace Limits Integration Tests
 * 
 * Tests that workspace limits are updated correctly when subscription changes.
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
    updateSubscriptionStatus: jest.fn(),
    saveSubscription: jest.fn(),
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

  it('should update limits when upgrading from starter to growth', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { DatastoreLimitService } = require('@/services/datastore-limit-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Starter
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'starter',
      subscriptionStatus: 'active',
    });

    // Updated subscription: Growth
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
              id: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Growth monthly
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

    // Verify limits updated for Growth plan
    expect(DatastoreLimitService.updatePageLimitsForUser).toHaveBeenCalledWith(
      'test_user_123',
      'growth',
      false // Not trialing
    );
  });

  it('should update limits when downgrading from growth to starter', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { DatastoreLimitService } = require('@/services/datastore-limit-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Growth
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'growth',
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

    // Verify limits updated for Starter plan
    expect(DatastoreLimitService.updatePageLimitsForUser).toHaveBeenCalledWith(
      'test_user_123',
      'starter',
      false
    );
  });

  it('should update limits when entering trial period', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { DatastoreLimitService } = require('@/services/datastore-limit-service');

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

    // Verify limits updated for Starter plan with trial
    expect(DatastoreLimitService.updatePageLimitsForUser).toHaveBeenCalledWith(
      'test_user_123',
      'starter',
      true // Trialing
    );
  });

  it('should NOT update limits when plan unchanged', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { DatastoreLimitService } = require('@/services/datastore-limit-service');

    const customer = createMockCustomer({
      id: 'cus_test_123',
      metadata: { firebase_uid: 'test_user_123' },
    });

    // Previous subscription: Starter
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'starter',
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

    // Verify limits NOT updated (plan unchanged)
    expect(DatastoreLimitService.updatePageLimitsForUser).not.toHaveBeenCalled();
  });
});
