'use client';

import { useEffect, useState } from 'react';
import { displayCurrency, type PlanCurrency } from '@/lib/billing/currency';
import { visitorRegion } from '@/lib/visitor-region';

/**
 * The currency a page prices the plans in for this reader (#3411): their
 * subscription's once they pay (it never changes), else EUR where the euro is
 * the currency (the country the load balancer saw, the same signal Stripe
 * Checkout reads), USD elsewhere.
 *
 * USD until the region check answers (it is already fetched once per page for
 * PostHog and the cookie banner), so server HTML and the first render agree.
 */
export function useDisplayCurrency(subscriptionCurrency?: string | null): PlanCurrency {
  const [country, setCountry] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void visitorRegion().then((region) => {
      if (live) setCountry(region.country);
    });
    return () => {
      live = false;
    };
  }, []);
  return displayCurrency({ subscriptionCurrency, country });
}
