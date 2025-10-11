export interface StripeSubscription {
  id: string;
  status: 'active' | 'canceled' | 'incomplete' | 'incomplete_expired' | 'past_due' | 'trialing' | 'unpaid';
  current_period_start: number;
  current_period_end: number;
  cancel_at_period_end: boolean;
  plan: {
    id: string;
    name: string;
    price: number;
    interval: 'month' | 'year';
  };
}

export interface StripeCustomer {
  id: string;
  email: string;
  name?: string;
  subscription?: StripeSubscription;
}

export interface PricingTier {
  id: string;
  name: string;
  price: {
    monthly: number;
    yearly: number;
  };
  features: string[];
  stripePriceId: {
    monthly: string;
    yearly: string;
  };
}

