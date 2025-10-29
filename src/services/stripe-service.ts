import { PricingTier } from '@/types/stripe';

export interface CreateCheckoutSessionParams {
  priceId: string;
  customerId?: string;
  userEmail?: string;
  userName?: string;
  successUrl?: string;
  cancelUrl?: string;
  metadata?: Record<string, string>;
}

export interface CustomerPortalParams {
  customerId: string;
  returnUrl?: string;
}

export class StripeService {
  static async createCheckoutSession(params: CreateCheckoutSessionParams) {
    const response = await fetch('/api/stripe/create-checkout-session', {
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
    const response = await fetch('/api/stripe/create-customer-portal', {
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
      monthly: 'price_1SNXfQAwJiqMayH6ouSBRCQz', // Starter Monthly
      yearly: 'price_1SNXfQAwJiqMayH6KyKYYIxZ',   // Starter Yearly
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
      monthly: 'price_1SNXfRAwJiqMayH6Hdy0Khec', // Growth Monthly
      yearly: 'price_1SNXfRAwJiqMayH6tpVRCrqG',   // Growth Yearly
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
      monthly: 'price_1SNXfSAwJiqMayH6NXUDDBD7', // Business Monthly
      yearly: 'price_1SNXfSAwJiqMayH6OxEjRCha',   // Business Yearly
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
      monthly: 'price_1SNXfTAwJiqMayH6zSOr9Kav', // Agency Monthly
      yearly: 'price_1SNXfTAwJiqMayH6UnxNmRNX',   // Agency Yearly
    },
  },
]; 