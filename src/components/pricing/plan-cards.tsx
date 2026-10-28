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
function usePlanReader() {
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
  /** The card that is the reader's: the trial runs on Pro. */
  const currentCard: CardPlan | null = tier === 'free' ? 'free' : tier === 'trial' ? 'builder' : paidTier;
  return { resolving, signedIn: !authLoading && user !== null, plans, tier, paidTier, currentCard };
}

type Reader = ReturnType<typeof usePlanReader>;

/**
 * The dark card: Pro, where every trial starts, until someone pays; then the
 * plan they pay for. Shared by the cards and the compare table.
 */
function featuredFor(reader: Reader): { featured: CardPlan; paying: boolean } {
  return { featured: reader.paidTier ?? 'builder', paying: reader.paidTier !== null };
}

export function useFeaturedPlan(): CardPlan {
  return featuredFor(usePlanReader()).featured;
}

/** A payer's own card is dark but still clickable (switch period, manage). */
function featuredButtonExtra(plan: CardPlan, featured: CardPlan, paying: boolean): string | false {
  return paying && plan === featured && 'cursor-pointer hover:bg-[#34322E]';
}

type Action =
  | { kind: 'start'; label: string }
  | { kind: 'link'; href: string; label: string; agency?: boolean };

/**
 * What a card's button says and where it goes.
 *
 * Signed out: Free and Pro start an account (the trial is Pro), Business and
 * Agency go to `/pricing?start=<plan>&interval=<interval>`, which
 * `ProCheckoutStarter` turns into Stripe Checkout after a sign-in. Signed in
 * on the plans, the buttons say what choosing them does for this reader, and
 * anything that would change a live subscription goes to `/billing`, where
 * the switch is confirmed inside the card.
 */
function planAction(plan: CardPlan, interval: Interval, reader: Reader, copy: ReturnType<typeof usePlanCopy>): Action {
  const { t } = copy;
  const tCurrent = (key: string, values?: Record<string, string>) => t(`current.${key}`, values);
  const start = `/pricing?start=${plan}&interval=${interval}`;
  const { plans, tier, paidTier } = reader;
  const onPlans = plans !== null && tier !== 'comped';

  if (plan === 'free') {
    if (!onPlans) return { kind: 'start', label: t('free.cta') };
    if (tier === 'free') return { kind: 'link', href: '/billing', label: tCurrent('yourCurrent') };
    return { kind: 'link', href: '/billing', label: paidTier ? tCurrent('moveToFree') : tCurrent('manage') };
  }
  const name = copy.name(plan);
  if (!onPlans) {
    if (plan === 'builder') {
      return reader.signedIn
        ? { kind: 'link', href: start, label: tCurrent('upgrade', { plan: name }) }
        : { kind: 'start', label: t('builder.cta', PLAN_COPY_VARS) };
    }
    return { kind: 'link', href: start, label: t(`${plan}.cta`), agency: plan === 'agency' };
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
  if (tier === 'trial' && plan === 'builder') {
    return { kind: 'link', href: start, label: tCurrent('keep', { plan: name }) };
  }
  return {
    kind: 'link',
    href: paidTier ? `/billing?plan=${plan}&interval=${interval}` : start,
    label: paidTier ? tCurrent('switch', { plan: name }) : tCurrent('upgrade', { plan: name }),
    agency: plan === 'agency',
  };
}

/** The reader-aware button, for the cards and the compare table's header. */
function PlanActionButton({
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
 * Pro's button is flame and the rest outlined, as drawn. A payer gets no
 * flame at all: their own plan is the dark card, and nothing nudges them to
 * switch.
 */
function variantFor(plan: CardPlan, featured: CardPlan, paying: boolean): 'flame' | 'outline' | 'currentDark' {
  if (plan !== featured) return 'outline';
  return paying ? 'currentDark' : 'flame';
}

/**
 * Free, Pro, Business and Agency, side by side, with one monthly/yearly
 * switch above. Used by `/pricing` (which also passes the interval to the
 * compare table) and by the landing's pricing section.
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
  const [own, setOwn] = useState<Interval>('year');
  const interval = controlled ?? own;
  const setBillingInterval = onIntervalChange ?? setOwn;

  // A monthly payer opens on monthly prices, once the subscription has loaded.
  const payerInterval = reader.plans?.proInterval;
  useEffect(() => {
    if (payerInterval) setBillingInterval(payerInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once the interval is known
  }, [payerInterval]);

  const { featured, paying } = featuredFor(reader);

  const badge = (plan: CardPlan) => {
    if (reader.currentCard === plan) {
      return (
        <PlanBadge tone="flame" hidden={reader.resolving}>
          {reader.tier === 'trial' ? t('current.trialBadge') : t('current.badge')}
        </PlanBadge>
      );
    }
    if (plan === 'builder' && !reader.currentCard) {
      return <PlanBadge tone="flame" hidden={reader.resolving}>{t('builder.badge')}</PlanBadge>;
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
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-4">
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
                    variantFor(plan, featured, paying),
                    cn(featuredButtonExtra(plan, featured, paying), reader.resolving && 'invisible')
                  )}
                />
              }
              sub={
                // Pro's line is about the trial, which a payer or a trial user is past.
                plan === 'builder' && (paying || reader.tier === 'trial') ? undefined : (
                  <span className={cn(reader.resolving && 'invisible')}>
                    {t(`${plan}.reassure`, PLAN_COPY_VARS)}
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

/** A compare-table header button: the same action as the plan's card, smaller. */
export function PlanHeaderAction({ plan, interval }: { plan: CardPlan; interval: Interval }) {
  const copy = usePlanCopy();
  const reader = usePlanReader();
  const { featured, paying } = featuredFor(reader);
  return (
    <PlanActionButton
      action={planAction(plan, interval, reader, copy)}
      interval={interval}
      arrow={false}
      className={planButtonClass(
        variantFor(plan, featured, paying),
        cn('px-2 py-[6px] text-[12.5px] [&_svg]:hidden', featuredButtonExtra(plan, featured, paying), reader.resolving && 'invisible')
      )}
    />
  );
}
