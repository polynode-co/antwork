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
  static async createCheckoutSession(params: CreateCheckoutSessionParams) {
    const response = await fetch('/api/app/stripe/create-checkout-session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(params),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create checkout session');
    }

    return response.json();
  }

  static async createCustomerPortalSession(params: CustomerPortalParams) {
    const response = await fetch('/api/app/stripe/create-customer-portal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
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
    id: 'starter',
    name: 'Starter',
    price: {
      monthly: 19,
      yearly: 182.40, // €19/month × 12 months × 0.8 (20% discount) = €182.40
    },
    features: [
      '5 social accounts',
      '1 workspace',
      '50 scheduled posts',
      'AntworkAI',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.starter.monthly,
      yearly: STRIPE_PRICE_IDS.starter.yearly,
    },
  },
  {
    id: 'growth',
    name: 'Growth',
    price: {
      monthly: 29,
      yearly: 278.40, // €29/month × 12 months × 0.8 (20% discount) = €278.40
    },
    features: [
      '15 social accounts',
      '5 workspaces',
      '300 scheduled posts',
      'AntworkAI',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.growth.monthly,
      yearly: STRIPE_PRICE_IDS.growth.yearly,
    },
  },
  {
    id: 'business',
    name: 'Business',
    price: {
      monthly: 89,
      yearly: 854.40, // €89/month × 12 months × 0.8 (20% discount) = €854.40
    },
    features: [
      '100 social accounts',
      '50 workspaces',
      'Unlimited scheduled posts',
      'Priority support',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.business.monthly,
      yearly: STRIPE_PRICE_IDS.business.yearly,
    },
  },
  {
    id: 'agency',
    name: 'Agency',
    price: {
      monthly: 249,
      yearly: 2390.40, // €249/month × 12 months × 0.8 (20% discount) = €2390.40
    },
    features: [
      '500 social accounts',
      '100 workspaces',
      'Unlimited scheduled posts',
      'Priority support',
    ],
    stripePriceId: {
      monthly: STRIPE_PRICE_IDS.agency.monthly,
      yearly: STRIPE_PRICE_IDS.agency.yearly,
    },
  },
]; 