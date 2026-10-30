'use client';

import { PLANS } from '@/lib/billing/entitlements';
import { cn } from '@/lib/utils';
import { PlanBadge, planButtonClass } from './plan-card';
import {
  PlanActionButton,
  featuredButtonExtra,
  planAction,
  usePlanReader,
  useOpenOnPayerInterval,
  variantFor,
  type Reader,
} from './plan-cards';
import { usePlanCopy } from './plan-copy';
import { PlanGroupsGrid, type PlanParts } from './plan-groups-grid';
import { planCardPrice, type CardPlan, type Interval } from './plan-prices';

type Copy = ReturnType<typeof usePlanCopy>;

/**
 * `/pricing`'s plans, from the Pencil frame "PRICING — Alt A · Two groups"
 * (`ikNom`): Free, Pro, Business and Scale as four equal cards "for your
 * brand", then Agency as one wide block "for agencies". Each plan leads with
 * its account count as a large number; the checklist under it is the rest.
 *
 * The reader-aware parts (the "your plan" badge, the payer's dark card, what
 * each button says and where it goes) are the ones `PlanCards` draws, from
 * the same `usePlanReader` / `planAction`.
 */
export function PlanGroups({
  interval,
  onIntervalChange,
}: {
  interval: Interval;
  onIntervalChange: (value: Interval) => void;
}) {
  const copy = usePlanCopy();
  const reader = usePlanReader();
  useOpenOnPayerInterval(reader, onIntervalChange);
  return (
    <PlanGroupsGrid
      interval={interval}
      copy={copy}
      parts={(plan) => planParts(plan, interval, reader, copy)}
      footnote={copy.t('taxNote')}
    />
  );
}

/** What a plan's price, note, badge and button are for this reader. */
function planParts(plan: CardPlan, interval: Interval, reader: Reader, copy: Copy): PlanParts {
  const { t } = copy;
  const featured = reader.paidTier;
  const dark = plan === featured;
  // A reader holding the founding offer sees their first-year price on
  // yearly, as `/billing` shows it.
  const offerPercent = reader.plans?.foundingOfferEndsAt ? PLANS.foundingOffer.percentOff : null;
  const discounted = plan !== 'free' && interval === 'year' && offerPercent !== null;
  const price = planCardPrice(plan, interval, discounted ? offerPercent : null);
  const note =
    plan === 'free'
      ? t('free.noCard')
      : discounted
        ? t('firstYear', { first: price.firstYear ?? '', total: price.yearTotal })
        : interval === 'year'
          ? t('billedYearly', { total: price.yearTotal })
          : t('orYearly', { total: price.yearTotal });
  const badge =
    reader.currentCard === plan ? (
      <PlanBadge tone="flame" hidden={reader.resolving}>
        {reader.tier === 'trial' ? t('current.trialBadge') : t('current.badge')}
      </PlanBadge>
    ) : null;
  const button = (
    <PlanActionButton
      action={planAction(plan, interval, reader, copy)}
      interval={interval}
      className={planButtonClass(
        variantFor(plan, featured),
        cn(featuredButtonExtra(plan, featured), reader.resolving && 'invisible')
      )}
    />
  );
  return {
    dark,
    price: `$${price.price}`,
    was: price.was ? `$${price.was}` : null,
    note,
    noteAccent: discounted,
    badge,
    button,
  };
}
