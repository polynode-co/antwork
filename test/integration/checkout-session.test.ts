import { POST } from '@/app/api/stripe/create-checkout-session/route';
import { NextRequest } from 'next/server';
import Stripe from 'stripe';

// Create a shared mock instance that will be reused
const mockStripeInstance = {
  customers: {
    retrieve: jest.fn(),
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  subscriptions: {
    list: jest.fn(),
  },
  checkout: {
    sessions: {
      create: jest.fn(),
    },
  },
};

// Mock Stripe to return the same instance every time
jest.mock('stripe', () => {
  return jest.fn().mockImplementation(() => mockStripeInstance);
});

// Route gates on verifyAuthOrRespond — supply a verified user so requests
// don't short-circuit to 401.
jest.mock('@/lib/api-auth', () => require('../utils/auth-mock').apiAuthMockFactory());

// Mock SubscriptionService
jest.mock('@/services/subscription-service', () => ({
  SubscriptionService: {
    getUserSubscription: jest.fn(),
  },
}));

// Mock StripeCustomerService
jest.mock('@/services/stripe-customer-service', () => ({
  StripeCustomerService: {
    getOrCreateStripeCustomer: jest.fn(),
  },
}));

// Mock stripe-price-ids
jest.mock('@/lib/stripe-price-ids', () => ({
  getPlanFromPriceId: jest.fn((priceId: string) => {
    // Map test price IDs to plans
    const priceMap: Record<string, string> = {
      'price_1ScObhAwwjzkYRxRAqvtCZG7': 'pro', // starter monthly
      'price_1ScObhAwwjzkYRxRlF1P7QzS': 'pro', // starter yearly
      'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'grow',  // pro monthly
      'price_1ScObhAwwjzkYRxRFXGJyJK9': 'grow',  // pro yearly
      'price_1ScObhAwwjzkYRxRdWNZSWNl': 'scale', // business monthly
      'price_1ScObhAwwjzkYRxRbU9rpVXN': 'scale', // business yearly
    };
    return priceMap[priceId] || null;
  }),
  STRIPE_PRICE_IDS: {
    starter: {
      productId: 'prod_TZXfs2FJcfuhEc',
      monthly: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
      yearly: 'price_1ScObhAwwjzkYRxRlF1P7QzS',
    },
    pro: {
      productId: 'prod_TZXftjWAfk4SWN',
      monthly: 'price_1ScObhAwwjzkYRxR4DT2Lmgk',
      yearly: 'price_1ScObhAwwjzkYRxRFXGJyJK9',
    },
  },
}));

describe('POST /api/stripe/create-checkout-session', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = {
      ...originalEnv,
      STRIPE_SECRET_KEY: 'sk_test_mock_key',
      APP_URL: 'http://localhost:3000',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.clearAllMocks();
  });

  it('should create checkout session for new customer with trial', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    // Mock: No existing subscription
    SubscriptionService.getUserSubscription.mockResolvedValue(null);

    // Mock: No previous subscriptions
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({
      data: [],
    });

    // Mock: Create new customer
    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_new_123');

    // Mock: Create checkout session
    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
      userName: 'Test User',
      successUrl: 'http://localhost:3000/home?success=true',
      cancelUrl: 'http://localhost:3000/#pricing?canceled=true',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.sessionId).toBe('cs_test_123');
    expect(data.url).toBe('https://checkout.stripe.com/test');

    // Trials were removed from checkout — free plan is permanent and paid plans
    // start billing immediately, so subscription_data carries no trial_period_days.
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        subscription_data: expect.not.objectContaining({
          trial_period_days: expect.anything(),
        }),
      })
    );
  });

  it('should create checkout session for existing customer without trial', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    // Mock: Customer has previous subscription
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({
      data: [
        {
          id: 'sub_old_123',
          status: 'canceled',
        },
      ],
    });

    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_existing_123');

    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // Pro monthly
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
      successUrl: 'http://localhost:3000/home?success=true',
      cancelUrl: 'http://localhost:3000/#pricing?canceled=true',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(200);

    // Verify NO trial period (has previous subscription)
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        subscription_data: expect.not.objectContaining({
          trial_period_days: expect.anything(),
        }),
      })
    );
  });

  it('should block duplicate subscription to same plan', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');

    // Mock: User already has active subscription to starter plan
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'pro',
      subscriptionStatus: 'active',
      subscriptionId: 'sub_existing_123',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // Starter monthly (same plan)
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(409); // Conflict
    expect(data.error).toContain('already have an active');
    expect(data.existingSubscription).toBeDefined();
  });

  it('should redirect a plan change to the billing portal instead of a new checkout', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    // Mock: User already has an active subscription on a different plan
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'pro',
      subscriptionStatus: 'active',
    });

    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({
      data: [{ id: 'sub_existing_123', status: 'active' }],
    });

    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_existing_123');

    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxR4DT2Lmgk', // maps to a different plan than current
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    // Plan changes for an active subscriber now go through the Customer Portal,
    // not a fresh checkout session.
    expect(response.status).toBe(400);
    expect(data.redirectToPortal).toBe(true);
    expect(mockStripeInstance.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('should verify tax configuration is enabled', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    SubscriptionService.getUserSubscription.mockResolvedValue(null); // No existing subscription
    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_new_123');
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({ data: [] });

    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    await POST(request);

    // Verify automatic tax is enabled
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        automatic_tax: {
          enabled: true,
        },
        tax_id_collection: {
          enabled: true,
        },
      })
    );
  });

  it('should redirect a different-plan change for an active Stripe subscriber to the portal', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    // Mock: User has an active subscription on a different plan
    SubscriptionService.getUserSubscription.mockResolvedValue({
      userId: 'test_user_123',
      plan: 'grow',
      subscriptionStatus: 'active',
    });

    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({
      data: [{ id: 'sub_existing_123', status: 'active' }],
    });

    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_existing_123');

    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7', // maps to a different plan than current
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    // A plan change on an active subscription is routed to the billing portal.
    expect(response.status).toBe(400);
    expect(data.redirectToPortal).toBe(true);
    expect(mockStripeInstance.checkout.sessions.create).not.toHaveBeenCalled();
  });

  it('should verify tax ID collection is enabled', async () => {
    const { SubscriptionService } = require('@/services/subscription-service');
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    SubscriptionService.getUserSubscription.mockResolvedValue(null); // No existing subscription
    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_new_123');
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({ data: [] });

    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    await POST(request);

    // Verify tax ID collection is enabled for VAT exemption
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        tax_id_collection: {
          enabled: true,
        },
      })
    );
  });

  it('should return error when price ID is missing', async () => {
    const requestBody = {
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
    };

    const request = new NextRequest('http://localhost:3000/api/stripe/create-checkout-session', {
      method: 'POST',
      body: JSON.stringify(requestBody),
      headers: {
        'Content-Type': 'application/json',
      },
    });

    const response = await POST(request);
    const data = await response.json();

    expect(response.status).toBe(400);
    expect(data.error).toContain('Price ID is required');
  });
});
