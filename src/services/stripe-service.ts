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
      yearly: 228, // $19/month × 12 months = $228 total
    },
    features: [
      '1 active workspace',
      'All 6 journey stages',
      'Basic AI coaching',
      'Market intelligence alerts',
      'Template library access',
      'Export workspace reports',
      'Email support',
    ],
    stripePriceId: {
      monthly: 'price_1SE6QWBpr65SSTMTUkpBUCLH', // Starter Monthly
      yearly: 'price_1SE6QXBpr65SSTMTRYJsbK6H',   // Starter Yearly
    },
  },
  {
    id: 'pro',
    name: 'Pro',
    price: {
      monthly: 38,
      yearly: 456, // $38/month × 12 months = $456 total
    },
    features: [
      'Unlimited workspaces',
      'All 6 journey stages',
      'Advanced AI coaching',
      'Real-time market intelligence',
      'Premium template library',
      'Advanced export options',
      'Priority email support',
      'Advanced analytics',
      'Priority AI responses',
      'Basic integrations',
      'Workspace collaboration',
      'White-label reports',
    ],
    stripePriceId: {
      monthly: 'price_1SE6QXBpr65SSTMTronIslk3', // Pro Monthly
      yearly: 'price_1SE6QYBpr65SSTMTdGOYZ4FR',   // Pro Yearly
    },
  },
]; 