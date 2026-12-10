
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
  /** `payment_method_update` opens the portal on its card form. */
  flow?: 'payment_method_update';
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

