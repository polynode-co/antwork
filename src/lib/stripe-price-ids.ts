/**
 * Stripe Price IDs Configuration
 * 
 * This file contains all Stripe price IDs for subscription plans.
 * Update this file when price IDs change in Stripe.
 * 
 * Last updated: After recreating products with tax_behavior: 'exclusive'
 */

export const STRIPE_PRICE_IDS = {
  starter: {
    productId: 'prod_TKHfaU4NcwVDOT',
    monthly: 'price_1SNd5pAwJiqMayH60Oe0sYGk',
    yearly: 'price_1SNd5pAwJiqMayH68Ebw8W5d',
  },
  growth: {
    productId: 'prod_TKHfYgTgPm1l0Y',
    monthly: 'price_1SNd5qAwJiqMayH6QB7eDX5I',
    yearly: 'price_1SNd5qAwJiqMayH68U5MjxR8',
  },
  business: {
    productId: 'prod_TKHfLIBZdsTsBX',
    monthly: 'price_1SNd5rAwJiqMayH6HHJDeQ0p',
    yearly: 'price_1SNd5rAwJiqMayH6Lt4sexkW',
  },
  agency: {
    productId: 'prod_TKHfD3ogtOKOFy',
    monthly: 'price_1SNd5sAwJiqMayH6Ar3TwcTd',
    yearly: 'price_1SNd5sAwJiqMayH6rqFJ3gSb',
  },
} as const;

/**
 * Get all price IDs for a specific plan
 */
export function getPriceIds(plan: keyof typeof STRIPE_PRICE_IDS) {
  return STRIPE_PRICE_IDS[plan];
}

/**
 * Get monthly price ID for a plan
 */
export function getMonthlyPriceId(plan: keyof typeof STRIPE_PRICE_IDS): string {
  return STRIPE_PRICE_IDS[plan].monthly;
}

/**
 * Get yearly price ID for a plan
 */
export function getYearlyPriceId(plan: keyof typeof STRIPE_PRICE_IDS): string {
  return STRIPE_PRICE_IDS[plan].yearly;
}

/**
 * Get all price IDs (monthly + yearly) for a plan as an array
 */
export function getAllPriceIdsForPlan(plan: keyof typeof STRIPE_PRICE_IDS): string[] {
  return [STRIPE_PRICE_IDS[plan].monthly, STRIPE_PRICE_IDS[plan].yearly];
}

/**
 * Get plan name from price ID (reverse lookup)
 */
export function getPlanFromPriceId(priceId: string): keyof typeof STRIPE_PRICE_IDS | null {
  for (const [plan, prices] of Object.entries(STRIPE_PRICE_IDS)) {
    if (prices.monthly === priceId || prices.yearly === priceId) {
      return plan as keyof typeof STRIPE_PRICE_IDS;
    }
  }
  return null;
}

