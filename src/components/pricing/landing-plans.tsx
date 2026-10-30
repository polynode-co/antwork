'use client';

import { useState } from 'react';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { IntervalToggle } from './plan-card';
import { usePlanCopy } from './plan-copy';
import { PlanGroups } from './plan-groups';
import type { Interval } from './plan-prices';

/**
 * The landing's pricing section: `/pricing`'s plans as they are there, Free,
 * Pro, Business and Scale in a row and Agency in a wide row below, with the
 * monthly/yearly switch above them.
 */
export function LandingPlans() {
  const { t } = usePlanCopy();
  const [interval, setBillingInterval] = useState<Interval>('month');
  return (
    <div className="flex flex-col">
      <div className="flex justify-center pb-6">
        <IntervalToggle
          value={interval}
          onChange={setBillingInterval}
          label={t('intervalLabel')}
          monthly={t('monthly')}
          yearly={t('yearly')}
          save={t('yearlySave', PLAN_COPY_VARS)}
        />
      </div>
      <PlanGroups interval={interval} onIntervalChange={setBillingInterval} />
    </div>
  );
}
