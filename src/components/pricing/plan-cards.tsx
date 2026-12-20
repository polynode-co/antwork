'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { StartLink } from '@/components/marketing/start-link';
import { planButtonClass } from './plan-card';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { PLANS, activeBlackFridayOfferEnd, isPaidPlan, publicPlanId, type PaidPlan } from '@/lib/billing/entitlements';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useAuth } from '@/components/auth/auth-context';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import type { CardPlan, Interval } from './plan-prices';
import { usePlanCopy } from './plan-copy';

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
  // The yearly offer this reader sees: their own (the summary already knows
  // who can take one), or for a visitor with no summary the launch window,
  // which is open to everyone. Read on the client only, so server HTML never
  // carries a time-dependent offer and hydration always matches.
  // Black Friday is open to every visitor too (a visitor pays nothing).
  // The launch window is server configuration, asked once a page
  // (`/api/billing/launch-offer`).
  const blackFridayEnd = useSyncExternalStore(noSubscribe, readBlackFridayOfferEnd, noOffer);
  const launch = useVisitorLaunchOffer(plans === null);
  const yearlyOffer: YearlyOfferShown | null = plans
    ? (plans.yearlyOffer ?? null)
    : blackFridayEnd !== null
      ? { kind: 'black_friday', percentOff: PLANS.blackFridayOffer.percentOff, endsAt: new Date(blackFridayEnd).toISOString() }
      : launch !== null && Date.parse(launch.endsAt) > Date.now()
        ? { kind: 'launch', percentOff: launch.percentOff, endsAt: launch.endsAt }
        : null;
  return { resolving, signedIn: !authLoading && user !== null, plans, tier, paidTier, trialPlan, currentCard, canTrial, yearlyOffer };
}

/** A yearly offer as the plan pages show it. */
export interface YearlyOfferShown {
  /** `trial_end`: the trial-end first year off, in a signed-in reader's summary only. */
  kind: 'founding' | 'black_friday' | 'launch' | 'trial_end';
  percentOff: number;
  endsAt: string;
}

const noSubscribe = () => () => {};
const readBlackFridayOfferEnd = () => activeBlackFridayOfferEnd();
const noOffer = () => null;

type LaunchOfferShown = { percentOff: number; endsAt: string };
let launchOfferRequest: Promise<LaunchOfferShown | null> | null = null;

/** The open launch offer for a reader with no plans summary, fetched once a page. */
function useVisitorLaunchOffer(wanted: boolean): LaunchOfferShown | null {
  const [offer, setOffer] = useState<LaunchOfferShown | null>(null);
  useEffect(() => {
    if (!wanted) return;
    let live = true;
    launchOfferRequest ??= fetch('/api/billing/launch-offer')
      .then((r) => (r.ok ? (r.json() as Promise<{ launchOffer?: LaunchOfferShown | null }>) : null))
      .then((body) => {
        const o = body?.launchOffer;
        return o && typeof o.percentOff === 'number' && typeof o.endsAt === 'string' ? o : null;
      })
      .catch(() => {
        // error-reporting: log-only — without an answer the page shows no launch offer, the safe side.
        return null;
      });
    void launchOfferRequest.then((o) => {
      if (live) setOffer(o);
    });
    return () => {
      live = false;
    };
  }, [wanted]);
  return wanted ? offer : null;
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
  | {
      kind: 'link';
      href: string;
      label: string;
      agency?: boolean;
      trial?: boolean;
      /**
       * A second, quieter way to the same plan, drawn as a link under the
       * button. Inside a trial another plan's button pays for it, and this
       * moves the trial there for free instead (same end date).
       */
      alt?: { href: string; label: string };
    };

/**
 * What a card's button says and where it goes.
 *
 * Signed out: Free and Pro start an account (every sign-up's trial is Pro);
 * Business, Scale and Agency start that plan's trial through
 * `/pricing?start=<plan>&interval=<interval>&trial=1`, which
 * `ProCheckoutStarter` turns into that trial after a sign-up (or, for an
 * account whose trial is used, into Stripe Checkout). Signed in on the
 * plans, the buttons say what choosing them does for this reader: while the
 * account's one trial is open, any paid plan is bought straight away (the
 * trial's own plan is "kept"), and another plan's card also links to moving
 * the trial to it for free (same end date); after it, a plan is bought. Anything that would change a live subscription goes to
 * `/billing`, where the switch is confirmed inside the card.
 */
export function planAction(plan: CardPlan, interval: Interval, reader: Reader, copy: ReturnType<typeof usePlanCopy>): Action {
  const { t } = copy;
  const tCurrent = (key: string, values?: Record<string, string>) => t(`current.${key}`, values);
  const start = `/pricing?start=${publicPlanId(plan)}&interval=${interval}`;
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
  if (reader.canTrial && tier === 'trial') {
    // Inside the trial another plan is bought straight away, as on /billing;
    // moving the trial to it (same end date, so not a fresh N days) is the
    // quieter link under the button.
    const endsAt = plans.trialEndsAt;
    const date = endsAt
      ? new Date(endsAt).toLocaleDateString(copy.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' })
      : null;
    return {
      kind: 'link',
      href: start,
      label: tCurrent('get', { plan: name }),
      agency: plan === 'agency',
      alt: {
        href: trialStart,
        label: date ? tCurrent('switchTrialAlt', { date }) : tCurrent('switchTrialAltNoDate'),
      },
    };
  }
  if (reader.canTrial && !paidTier) {
    return { kind: 'link', href: trialStart, label: t(`${plan}.cta`, PLAN_COPY_VARS), agency: plan === 'agency', trial: true };
  }
  return {
    kind: 'link',
    href: paidTier ? `/billing?plan=${publicPlanId(plan)}&interval=${interval}` : start,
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
