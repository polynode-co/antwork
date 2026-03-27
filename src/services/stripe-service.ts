import { PricingTier } from '@/types/stripe';
import { STRIPE_PRICE_IDS } from '@/lib/stripe-price-ids';

export interface CreateCheckoutSessionParams {
  priceId: string;
  customerId?: string;
  userEmail?: string;
  userName?: string;
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Record<string, string>;
  isBusiness?: boolean; // Whether the customer is a business (affects tax calculation)
}

export interface CustomerPortalParams {
  customerId: string;
  returnUrl?: string;
}

export class StripeService {
  static async createCheckoutSession(params: CreateCheckoutSessionParams, authToken: string) {
    const response = await fetch('/api/stripe/create-checkout-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create checkout session');
    }

    return response.json();
  }

  static async createCustomerPortalSession(params: CustomerPortalParams, authToken: string) {
    const response = await fetch('/api/stripe/create-customer-portal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${authToken}`,
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create customer portal session');
    }

    return response.json();
  }

  static redirectToCheckout(sessionId: string) {
    // This will be handled by the Stripe.js redirectToCheckout method
    return { sessionId };
  }

  static redirectToCustomerPortal(url: string) {
    window.location.href = url;
  }
}

// Pricing tiers configuration with Stripe price IDs
export const PRICING_TIERS: PricingTier[] = [
  {
    id: 'solo',
    name: 'Solo',
    price: {
      monthly: 19,
      yearly: 182,
    },
    features: [
      '5 social accounts',
      '100 posts / month',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.solo.monthly,
      yearly: STRIPE_PRICE_IDS.solo.yearly,
    },
  },
  {
    id: 'grow',
    name: 'Grow',
    price: {
      monthly: 49,
      yearly: 470,
    },
    features: [
      '15 social accounts',
      'Unlimited posts',
      'Brand DNA & voice',
      'All MCP tools',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.grow.monthly,
      yearly: STRIPE_PRICE_IDS.grow.yearly,
    },
  },
  {
    id: 'scale',
    name: 'Scale',
    price: {
      monthly: 99,
      yearly: 950,
    },
    features: [
      '50 social accounts',
      'Unlimited posts',
      'Brand DNA & voice',
      'All MCP tools',
      'Priority support',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.scale.monthly,
      yearly: STRIPE_PRICE_IDS.scale.yearly,
    },
  },
]; 