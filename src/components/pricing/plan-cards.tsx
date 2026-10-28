'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Layers, Sprout, Zap } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { raisedCardClass } from '@/components/ui/raised-button';
import { StartLink } from '@/components/marketing/start-link';
import { IntervalPill, PlanCard, planButtonClass } from './plan-card';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { isPaidPlan, type PaidPlan } from '@/lib/billing/entitlements';
import { useSubscriptionContext } from '@/contexts/subscription-context';
import { useAuth } from '@/components/auth/auth-context';
import { SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';

type Interval = 'month' | 'year';

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]';

/**
 * Every number here comes from `PLANS` (`src/lib/billing/plans.json`) through
 * `PLAN_COPY_VARS`, the same file the server enforces and
 * `pricing-limits.test.ts` holds to Terraform's Stripe `unit_amount`. The copy
 * carries placeholders only, so repricing is one edit and the page cannot
 * quote a figure nobody is charged.
 */
const PRICING_VARS = PLAN_COPY_VARS;

const PAID_PRICES: Record<PaidPlan, { month: string; year: string; yearMonthly: string }> = {
  builder: {
    month: PRICING_VARS.builderPrice,
    year: PRICING_VARS.builderYearly,
    yearMonthly: PRICING_VARS.builderYearlyMonthly,
  },
  business: {
    month: PRICING_VARS.businessPrice,
    year: PRICING_VARS.businessYearly,
    yearMonthly: PRICING_VARS.businessYearlyMonthly,
  },
  agency: {
    month: PRICING_VARS.agencyPrice,
    year: PRICING_VARS.agencyYearly,
    yearMonthly: PRICING_VARS.agencyYearlyMonthly,
  },
};

/**
 * Free, Pro and Business, side by side, with one monthly/yearly switch
 * above the paid cards.
 *
 * Free's CTA is the sign-up `StartLink`. The paid CTAs go to
 * `/pricing?start=builder` and `/pricing?start=business`, which
 * `ProCheckoutStarter` turns into checkout for a signed-in reader and a
 * sign-in for everyone else. Pro is the highlighted card: it is the plan
 * every trial runs on.
 *
 * Signed in on the plans, the cards also say where the reader stands: their
 * plan is marked, its button goes to `/billing`, and the others say what
 * choosing them does (upgrade, switch, keep Pro after the trial, move to
 * Free). Everyone else, legacy and per-account users included, sees the
 * public cards.
 */
export function PlanCards() {
  const t = useTranslations('aiNative.pricingPage.plans');
  const tPlans = useTranslations('aiNative.pricingPage.plans.current');
  const { subscription, loading: subscriptionLoading } = useSubscriptionContext();
  const { user, loading: authLoading } = useAuth();
  // Until we know who is reading, the parts that differ by reader (badges,
  // buttons, the lines under them) are held invisible rather than drawn as
  // the public version and then swapped, which flashed "Get Pro" at a payer
  // for about a second. Invisible, not absent: the layout does not jump, and
  // the server HTML still carries the links for crawlers.
  // Never held for long: a load that is skipped (an unverified email) never
  // reports done, and buttons that never appear are worse than a flash.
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
  const currentCard: 'free' | PaidPlan | null =
    tier === 'free' ? 'free' : tier === 'trial' ? 'builder' : paidTier;
  const [interval, setBillingInterval] = useState<Interval>('month');
  const yearly = interval === 'year';

  // A yearly payer opens on yearly prices, once the subscription has loaded.
  useEffect(() => {
    if (plans?.proInterval === 'year') setBillingInterval('year');
  }, [plans?.proInterval]);

  /** What a paid card's button says and does for a signed-in plans reader. */
  const paidAction = (plan: PaidPlan): { href: string; label: string } => {
    const name = t(`${plan}.name`);
    if (!plans || tier === 'comped') return { href: `/pricing?start=${plan}`, label: t(`${plan}.cta`) };
    if (paidTier === plan) {
      // Their plan on the other billing period: the switch lives on /billing.
      const otherInterval = plans.proInterval !== null && plans.proInterval !== interval;
      return {
        href: '/billing',
        label: otherInterval
          ? tPlans(interval === 'year' ? 'switchToYearly' : 'switchToMonthly')
          : tPlans('manage'),
      };
    }
    if (tier === 'trial' && plan === 'builder') {
      return { href: `/pricing?start=${plan}`, label: tPlans('keep', { plan: name }) };
    }
    return {
      href: `/pricing?start=${plan}`,
      label: paidTier ? tPlans('switch', { plan: name }) : tPlans('upgrade', { plan: name }),
    };
  };

  const badge = (card: 'free' | PaidPlan) => {
    const text = currentCard === card
      ? tier === 'trial' ? tPlans('trialBadge') : tPlans('badge')
      : card === 'builder' && !currentCard ? t('builder.badge') : null;
    if (!text) return null;
    return (
      <span
        className={cn(
          'font-mono text-[10px] font-semibold tracking-[1px] uppercase text-flame',
          resolving && 'invisible'
        )}
      >
        {text}
      </span>
    );
  };

  const paidCard = (plan: PaidPlan) => {
    const price = PAID_PRICES[plan];
    // `/pricing?start=${plan}` is the public action; `paidAction` refines it.
    const action = paidAction(plan);
    const features =
      plan === 'builder'
        ? [
            t('builder.features.accounts', PRICING_VARS),
            t('builder.features.posts'),
            t('builder.features.analytics'),
            t('builder.features.caps'),
            t('builder.features.workspaces'),
          ]
        : [
            t('business.features.accounts', PRICING_VARS),
            yearly
              ? t('business.features.extraYearly', PRICING_VARS)
              : t('business.features.extraMonthly', PRICING_VARS),
          ];
    return (
      <PlanCard
        name={t(`${plan}.name`)}
        tagline={t(`${plan}.tagline`, PRICING_VARS)}
        icon={plan === 'builder' ? Zap : Layers}
        dark={plan === 'builder'}
        badge={badge(plan)}
        price={`$${yearly ? price.yearMonthly : price.month}`}
        unit={t('perMonth')}
        note={yearly ? t('billedYearly', { total: price.year }) : t('orYearly', { total: price.year })}
        action={
          <Link
            href={action.href}
            className={planButtonClass(plan === 'builder' ? 'light' : 'dark', resolving ? 'invisible' : undefined)}
          >
            {action.label}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        }
        lead={t(`${plan}.lead`)}
        features={features}
      />
    );
  };

  const freeButton = planButtonClass('outline', resolving ? 'invisible' : undefined);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center pb-6">
        <IntervalPill
          value={interval}
          onChange={setBillingInterval}
          label={t('intervalLabel')}
          monthly={t('monthly')}
          yearly={t('yearly')}
          save={t('yearlySave', PRICING_VARS)}
        />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <PlanCard
          name={t('free.name')}
          tagline={t('free.tagline')}
          icon={Sprout}
          badge={badge('free')}
          price="$0"
          unit={t('forever')}
          note={t('free.noCard')}
          action={
            plans && tier !== 'comped' ? (
              <Link href="/billing" className={freeButton}>
                {paidTier ? tPlans('moveToFree') : tPlans('manage')}
              </Link>
            ) : (
              <StartLink label={t('free.cta')} className={freeButton} />
            )
          }
          lead={t('free.lead')}
          features={(['accounts', 'posts', 'ai', 'workspaces'] as const).map((key) =>
            t(`free.features.${key}`, PRICING_VARS)
          )}
        />
        {paidCard('builder')}
        {paidCard('business')}
      </div>
      {/* No Agency plan exists yet: this row asks who wants one, and its
          clicks (AGENCY_PLAN_CLICKED) decide whether to build it. */}
      <Link
        href="/contact?topic=sales&subject=Agency%20plan&from=agency_card"
        onClick={() => trackEvent(EVENTS.AGENCY_PLAN_CLICKED, { interval })}
        className="group flex flex-col gap-3 rounded-[12px] bg-band px-6 py-[18px] md:flex-row md:items-center md:justify-between"
      >
        <div className="flex flex-col gap-1">
          <span className="font-sans text-[15px] font-semibold text-ink">{t('agency.tagline', PRICING_VARS)}</span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t('agency.short')}</span>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 font-sans text-[14px] font-semibold text-ink group-hover:text-flame">
          {t('agency.cta')}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </span>
      </Link>
      <p className="font-sans text-[12.5px] text-[#8C857D] text-center">{t('taxNote')}</p>
    </div>
  );
}

/**
 * Under the cards: the trial, then what the price list holds past Business's
 * accounts. Past the self-serve ceiling an unattended card stops being the
 * right way to buy, so the list ends in a person.
 */
export function PlanFinePrint() {
  const t = useTranslations('aiNative.pricingPage.plans');
  return (
    <div className="flex flex-col gap-3">
      <span className={EYEBROW}>{t('finePrint.eyebrow')}</span>
      <div className={raisedCardClass('grid grid-cols-1 md:grid-cols-3 rounded-[4px] bg-paper overflow-hidden')}>
        <div className="flex flex-col gap-1 px-5 py-4 border-b md:border-b-0 md:border-r border-rule">
          <span className="font-sans text-[13px] font-semibold text-ink">{t('finePrint.trialTitle', PRICING_VARS)}</span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('finePrint.trialBody', PRICING_VARS)}</span>
        </div>
        <div className="flex flex-col gap-1 px-5 py-4 border-b md:border-b-0 md:border-r border-rule">
          <span className="font-sans text-[13px] font-semibold text-ink">{t('finePrint.extraTitle', PRICING_VARS)}</span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('finePrint.extraBody', PRICING_VARS)}</span>
        </div>
        <Link href="/contact" className="group flex flex-col gap-1 px-5 py-4 hover:bg-band transition-colors">
          <span className="font-sans text-[13px] font-semibold text-ink group-hover:text-flame transition-colors">
            {t('finePrint.ceiling', { ceiling: SELF_SERVE_ACCOUNT_CEILING })}
          </span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-muted">{t('finePrint.ceilingValue')}</span>
        </Link>
      </div>
    </div>
  );
}
