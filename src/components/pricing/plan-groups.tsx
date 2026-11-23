'use client';

import { Link } from '@/i18n/routing';
import { cn } from '@/lib/utils';
import { money } from '@/lib/billing/plan-copy-vars';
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
  // A reader holding the founding offer, or anyone in the launch window, sees
  // the first-year price on yearly, as `/billing` shows it.
  const offerPercent = reader.yearlyOffer?.percentOff ?? null;
  const discounted = plan !== 'free' && interval === 'year' && offerPercent !== null;
  const price = planCardPrice(plan, interval, discounted ? offerPercent : null);
  const note =
    plan === 'free'
      ? t('free.noCard')
      : discounted
        ? t('firstYear', { saved: price.saved ?? '' })
        : interval === 'year'
          ? t('billedYearly', { total: price.yearTotal })
          : t('orYearly', { total: price.yearTotal });
  const badge =
    reader.currentCard === plan ? (
      <PlanBadge tone="flame" hidden={reader.resolving}>
        {reader.tier === 'trial' ? t('current.trialBadge') : t('current.badge')}
      </PlanBadge>
    ) : null;
  const action = planAction(plan, interval, reader, copy);
  const button = (
    <PlanActionButton
      action={action}
      interval={interval}
      className={planButtonClass(
        variantFor(plan, featured),
        cn(featuredButtonExtra(plan, featured), reader.resolving && 'invisible')
      )}
    />
  );
  return {
    dark,
    price: money(price.price, copy.locale),
    was: price.was ? money(price.was, copy.locale) : null,
    note,
    noteAccent: discounted,
    badge,
    button,
    // Inside a trial, moving it to this plan for free instead of paying now.
    sub:
      action.kind === 'link' && action.alt ? (
        <Link
          href={action.alt.href as never}
          className={cn('underline underline-offset-2 hover:text-ink', reader.resolving && 'invisible')}
        >
          {action.alt.label}
        </Link>
      ) : undefined,
  };
}
