'use client';

import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { StartLink } from '@/components/marketing/start-link';
import { IntervalToggle, PlanBadge, PlanCard, planButtonClass } from './plan-card';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { isPaidPlan, type PaidPlan } from '@/lib/billing/entitlements';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useAuth } from '@/components/auth/auth-context';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { planCardPrice, type CardPlan, type Interval } from './plan-prices';
import { CARD_PLANS, usePlanCopy } from './plan-copy';

/** Who is reading `/pricing`: their plans summary, once known. */
export function usePlanReader() {
  const { subscription, loading: subscriptionLoading } = useSubscriptionContext();
  const { user, loading: authLoading } = useAuth();
  // Until we know who is reading, the parts that differ by reader (badges,
  // buttons, the lines under them) are held invisible rather than drawn as
  // the public version and then swapped, which flashed "Get Pro" at a payer
  // for about a second. Invisible, not absent: the layout does not jump, and
  // the server HTML still carries the links for crawlers. Never held for
  // long: a load that is skipped (an unverified email) never reports done.
  const [waitedEnough, setWaitedEnough] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaitedEnough(true), 3000);
    return () => clearTimeout(timer);
  }, []);
  const resolving =
    !waitedEnough && (authLoading || (user !== null && subscriptionLoading && !subscription));
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null;
  const tier = plans?.tier ?? null;
  const paidTier: PaidPlan | null = isPaidPlan(tier) ? tier : null;
  /** The plan the running trial gives (Pro unless another was chosen). */
  const trialPlan: PaidPlan | null = tier === 'trial' ? (plans?.trialPlan ?? 'builder') : null;
  /** The card that is the reader's: a trial's is the plan it gives. */
  const currentCard: CardPlan | null = tier === 'free' ? 'free' : (trialPlan ?? paidTier);
  /** Whether a paid card's button tries the plan (no card) rather than buying it. */
  const canTrial = plans?.canTrial === true;
  return { resolving, signedIn: !authLoading && user !== null, plans, tier, paidTier, trialPlan, currentCard, canTrial };
}

export type Reader = ReturnType<typeof usePlanReader>;

/**
 * The one card drawn dark: the plan the reader pays for. Nobody else sees a
 * featured plan. Shared by the cards and the compare table.
 */
export function useFeaturedPlan(): CardPlan | null {
  return usePlanReader().paidTier;
}

/** A payer's own card is dark but still clickable (switch period, manage). */
export function featuredButtonExtra(plan: CardPlan, featured: CardPlan | null): string | false {
  return plan === featured && 'cursor-pointer hover:bg-[#34322E]';
}

export type Action =
  | { kind: 'start'; label: string }
  | { kind: 'link'; href: string; label: string; agency?: boolean; trial?: boolean };

/**
 * What a card's button says and where it goes.
 *
 * Signed out: Free and Pro start an account (every sign-up's trial is Pro);
 * Business, Scale and Agency start that plan's trial through
 * `/pricing?start=<plan>&interval=<interval>&trial=1`, which
 * `ProCheckoutStarter` turns into that trial after a sign-up (or, for an
 * account whose trial is used, into Stripe Checkout). Signed in on the
 * plans, the buttons say what choosing them does for this reader: while the
 * account's one trial is open, another paid plan moves the trial to it (same
 * end date) and the trial's own plan is kept by paying; after it, a plan is
 * bought. Anything that would change a live subscription goes to
 * `/billing`, where the switch is confirmed inside the card.
 */
export function planAction(plan: CardPlan, interval: Interval, reader: Reader, copy: ReturnType<typeof usePlanCopy>): Action {
  const { t } = copy;
  const tCurrent = (key: string, values?: Record<string, string>) => t(`current.${key}`, values);
  const start = `/pricing?start=${plan}&interval=${interval}`;
  const trialStart = `${start}&trial=1`;
  const { plans, tier, paidTier } = reader;
  // A comp (unlimited, or at a plan) has nothing to buy or switch: the cards
  // read as they do for anyone off the plans, except a comp's own plan,
  // which goes to /billing, where it shows as on the house.
  const onPlans = plans !== null && tier !== 'comped' && plans.comped !== true;
  if (plans?.comped && plan === paidTier) return { kind: 'link', href: '/billing', label: tCurrent('manage') };

  if (plan === 'free') {
    if (!onPlans) return { kind: 'start', label: t('free.cta') };
    if (tier === 'free') return { kind: 'link', href: '/billing', label: tCurrent('yourCurrent') };
    return { kind: 'link', href: '/billing', label: paidTier ? tCurrent('moveToFree') : tCurrent('manage') };
  }
  const name = copy.name(plan);
  if (!onPlans) {
    if (reader.signedIn) {
      return { kind: 'link', href: start, label: tCurrent('upgrade', { plan: name }), agency: plan === 'agency' };
    }
    // Pro's trial is the one every sign-up gets, so Pro just starts an account.
    if (plan === 'builder') return { kind: 'start', label: t('builder.cta', PLAN_COPY_VARS) };
    return { kind: 'link', href: trialStart, label: t(`${plan}.cta`, PLAN_COPY_VARS), agency: plan === 'agency', trial: true };
  }
  if (paidTier === plan) {
    // Their plan on the other billing period: the switch lives on /billing.
    const otherInterval = plans.proInterval !== null && plans.proInterval !== interval;
    return {
      kind: 'link',
      href: '/billing',
      label: otherInterval ? tCurrent(interval === 'year' ? 'switchToYearly' : 'switchToMonthly') : tCurrent('manage'),
    };
  }
  if (tier === 'trial' && plan === reader.trialPlan) {
    return { kind: 'link', href: start, label: tCurrent('keep', { plan: name }), agency: plan === 'agency' };
  }
  if (reader.canTrial && !paidTier) {
    return {
      kind: 'link',
      href: trialStart,
      // Inside the trial the end date stays, so it is not a fresh N days.
      label: tier === 'trial' ? tCurrent('switchTrial', { plan: name }) : t(`${plan}.cta`, PLAN_COPY_VARS),
      agency: plan === 'agency',
      trial: true,
    };
  }
  return {
    kind: 'link',
    href: paidTier ? `/billing?plan=${plan}&interval=${interval}` : start,
    label: paidTier ? tCurrent('switch', { plan: name }) : tCurrent('upgrade', { plan: name }),
    agency: plan === 'agency',
  };
}

/** The reader-aware button, for the cards and the compare table's header. */
export function PlanActionButton({
  action,
  interval,
  className,
  arrow = true,
}: {
  action: Action;
  interval: Interval;
  className: string;
  arrow?: boolean;
}) {
  if (action.kind === 'start') return <StartLink label={action.label} className={className} />;
  return (
    <Link
      href={action.href as never}
      // The Agency plan replaced a "talk to us" fake door; its clicks are
      // still the demand signal, so the event stays on its button.
      onClick={action.agency ? () => trackEvent(EVENTS.AGENCY_PLAN_CLICKED, { interval }) : undefined}
      className={className}
    >
      {action.label}
      {arrow && <ArrowRight className="h-4 w-4" aria-hidden />}
    </Link>
  );
}

/**
 * No plan is pushed: Free outlined, the paid plans solid. A payer's own plan
 * is the dark card, its button the dark slab.
 */
export function variantFor(plan: CardPlan, featured: CardPlan | null): 'dark' | 'outline' | 'currentDark' {
  if (plan === featured) return 'currentDark';
  return plan === 'free' ? 'outline' : 'dark';
}

/** A monthly payer opens on monthly prices, once the subscription has loaded. */
export function useOpenOnPayerInterval(reader: Reader, setBillingInterval: (value: Interval) => void) {
  const payerInterval = reader.plans?.proInterval;
  useEffect(() => {
    if (payerInterval) setBillingInterval(payerInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the interval is known
  }, [payerInterval]);
}

/**
 * Free, Pro, Business, Scale and Agency, side by side, with one monthly/yearly
 * switch above, in one row. The landing's pricing section; `/pricing` groups
 * the same plans (`PlanGroups`).
 */
export function PlanCards({
  interval: controlled,
  onIntervalChange,
}: {
  interval?: Interval;
  onIntervalChange?: (value: Interval) => void;
} = {}) {
  const copy = usePlanCopy();
  const { t } = copy;
  const reader = usePlanReader();
  const [own, setOwn] = useState<Interval>('month');
  const interval = controlled ?? own;
  const setBillingInterval = onIntervalChange ?? setOwn;

  useOpenOnPayerInterval(reader, setBillingInterval);

  const featured = reader.paidTier;
  const paying = featured !== null;

  const badge = (plan: CardPlan) => {
    if (reader.currentCard === plan) {
      return (
        <PlanBadge tone="flame" hidden={reader.resolving}>
          {reader.tier === 'trial' ? t('current.trialBadge') : t('current.badge')}
        </PlanBadge>
      );
    }
    if (plan === 'agency') return <PlanBadge tone="ink">{t('newBadge')}</PlanBadge>;
    return null;
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center pb-8">
        <IntervalToggle
          value={interval}
          onChange={setBillingInterval}
          label={t('intervalLabel')}
          monthly={t('monthly')}
          yearly={t('yearly')}
          save={t('yearlySave', PLAN_COPY_VARS)}
        />
      </div>
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 xl:gap-4">
        {CARD_PLANS.map((plan) => {
          const price = planCardPrice(plan, interval, null);
          const action = planAction(plan, interval, reader, copy);
          return (
            <PlanCard
              key={plan}
              name={copy.name(plan)}
              badge={badge(plan)}
              dark={plan === featured}
              price={`$${price.price}`}
              unit={t('perMonth')}
              note={
                plan === 'free'
                  ? t('free.noCard')
                  : interval === 'year'
                    ? t('billedYearly', { total: price.yearTotal })
                    : t('orYearly', { total: price.yearTotal })
              }
              noteAccent={plan === featured}
              tagline={copy.tagline(plan)}
              features={copy.features(plan, interval)}
              action={
                <PlanActionButton
                  action={action}
                  interval={interval}
                  className={planButtonClass(
                    variantFor(plan, featured),
                    cn(featuredButtonExtra(plan, featured), reader.resolving && 'invisible')
                  )}
                />
              }
              sub={
                // Pro's line is about the trial, which a payer is past; the
                // trial's own card is kept by paying, so it has no line.
                (plan === 'builder' && paying) || (reader.tier === 'trial' && plan === reader.trialPlan) ? undefined : (
                  <span className={cn(reader.resolving && 'invisible')}>
                    {action.kind === 'link' && action.trial
                      ? t('builder.reassure', PLAN_COPY_VARS)
                      : t(`${plan}.reassure`, PLAN_COPY_VARS)}
                  </span>
                )
              }
            />
          );
        })}
      </div>
      <p className="pt-4 text-center font-sans text-[12.5px] text-[#8C857D]">{t('taxNote')}</p>
    </div>
  );
}

/** A compare-table header button: the same action as the plan's card, smaller; the arrow only where the column is wide enough. */
export function PlanHeaderAction({ plan, interval }: { plan: CardPlan; interval: Interval }) {
  const copy = usePlanCopy();
  const reader = usePlanReader();
  const featured = reader.paidTier;
  return (
    <PlanActionButton
      action={planAction(plan, interval, reader, copy)}
      interval={interval}
      className={planButtonClass(
        variantFor(plan, featured),
        cn(
          'px-3 py-[9px] text-center text-[13px] leading-tight [&_svg]:hidden xl:[&_svg]:block [&_svg]:h-[13px] [&_svg]:w-[13px] [&_svg]:shrink-0',
          featuredButtonExtra(plan, featured),
          reader.resolving && 'invisible'
        )
      )}
    />
  );
}
