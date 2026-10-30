'use client';

import { useState } from 'react';
import { PlanGroups } from './plan-groups';
import type { Interval } from './plan-prices';
import { PricingHeader } from './pricing-header';

/**
 * The landing's pricing section: the top half of `/pricing` as it is there,
 * its header (as an `h2`) and the plans, Free, Pro, Business and Scale in a
 * row and Agency in a wide row below.
 */
export function LandingPlans() {
  const [interval, setBillingInterval] = useState<Interval>('month');
  return (
    <div className="flex flex-col">
      <PricingHeader interval={interval} onIntervalChange={setBillingInterval} as="h2" />
      <div className="pt-14">
        <PlanGroups interval={interval} onIntervalChange={setBillingInterval} />
      </div>
    </div>
  );
}
