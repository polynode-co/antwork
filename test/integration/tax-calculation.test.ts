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
    const priceMap: Record<string, string> = {
      'price_1ScObhAwwjzkYRxRAqvtCZG7': 'pro',
      'price_1ScObhAwwjzkYRxR4DT2Lmgk': 'grow',
    };
    return priceMap[priceId] || null;
  }),
}));

describe('Tax Calculation Integration', () => {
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

  it('should create checkout session with tax calculation enabled for EU address', async () => {
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_new_123');
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({ data: [] });

    // Mock checkout session with tax calculation (Spain - 21% VAT)
    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
      amount_subtotal: 2900, // €29.00
      amount_total: 3509, // €35.09 (with 21% VAT)
      automatic_tax: {
        enabled: true,
        status: 'complete',
      },
      total_details: {
        amount_discount: 0,
        amount_shipping: 0,
        amount_tax: 609, // €6.09 (21% of €29.00)
      },
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
      isBusiness: false,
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
    
    // Verify automatic tax is enabled
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        automatic_tax: {
          enabled: true,
        },
        billing_address_collection: 'required', // Required for tax calculation
      })
    );

    // Verify tax calculation would be applied (mocked response shows tax)
    expect(data.sessionId).toBe('cs_test_123');
  });

  it('should enable tax ID collection for VAT exemption', async () => {
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

    StripeCustomerService.getOrCreateStripeCustomer.mockResolvedValue('cus_new_123');
    (mockStripeInstance.subscriptions.list as jest.Mock).mockResolvedValue({ data: [] });

    // Mock checkout session with VAT exemption (tax becomes €0)
    (mockStripeInstance.checkout.sessions.create as jest.Mock).mockResolvedValue({
      id: 'cs_test_123',
      url: 'https://checkout.stripe.com/test',
      amount_subtotal: 2900,
      amount_total: 2900, // No tax with valid VAT
      automatic_tax: {
        enabled: true,
        status: 'complete',
      },
      total_details: {
        amount_discount: 0,
        amount_shipping: 0,
        amount_tax: 0, // Tax exempt with VAT number
      },
      customer_details: {
        tax_exempt: 'exempt',
        tax_ids: [
          {
            type: 'eu_vat',
            value: 'ESB12345678',
          },
        ],
      },
    });

    const requestBody = {
      priceId: 'price_1ScObhAwwjzkYRxRAqvtCZG7',
      customerId: 'test_user_123',
      userEmail: 'test@example.com',
      isBusiness: true, // Business customer can enter VAT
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
          enabled: true, // Allows VAT number entry
        },
      })
    );
  });

  it('should require billing address for tax calculation', async () => {
    const { StripeCustomerService } = require('@/services/stripe-customer-service');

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

    // Verify billing address collection is required for tax calculation
    expect(mockStripeInstance.checkout.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        billing_address_collection: 'required',
        automatic_tax: {
          enabled: true,
        },
      })
    );
  });
});
