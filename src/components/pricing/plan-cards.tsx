'use client';

import React, { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';
import { StartLink } from '@/components/marketing/start-link';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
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

function FeatureList({ items, tone }: { items: string[]; tone: 'free' | 'paid' }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item) => (
        <li key={item} className="flex items-start gap-2.5 font-sans text-[14px] leading-[1.45] text-ink">
          <Check
            className={cn('w-4 h-4 mt-[2px] shrink-0', tone === 'free' ? 'text-[#2F7D4F]' : 'text-flame')}
            strokeWidth={3}
            aria-hidden
          />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

type PaidPlan = 'builder' | 'business';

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
  const signedInOnPlans = plans !== null && tier !== 'comped';
  const paidTier: PaidPlan | null = tier === 'builder' || tier === 'business' ? tier : null;
  /** The card that is the reader's: the trial runs on Pro. */
  const currentCard: 'free' | PaidPlan | null =
    tier === 'free' ? 'free' : tier === 'trial' ? 'builder' : paidTier;
  const [interval, setBillingInterval] = useState<Interval>('month');
  const yearly = interval === 'year';

  // A yearly payer opens on yearly prices, once the subscription has loaded.
  useEffect(() => {
    if (plans?.proInterval === 'year') setBillingInterval('year');
  }, [plans?.proInterval]);

  const currentBadge = (card: 'free' | PaidPlan) =>
    currentCard === card ? (
      <span className="font-mono text-[10px] font-semibold tracking-[1px] uppercase text-flame">
        {tier === 'trial' ? tPlans('trialBadge') : tPlans('badge')}
      </span>
    ) : null;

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

  const toggle = (value: Interval) => {
    const selected = interval === value;
    return (
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        onClick={() => setBillingInterval(value)}
        className={cn(
          'px-3 py-1.5 rounded-[3px] font-sans text-[13px] font-semibold transition-colors',
          selected ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink'
        )}
      >
        {value === 'month' ? t('monthly') : t('yearly')}
        {value === 'year' && (
          <span className={cn('ml-1.5', selected ? 'text-paper' : 'text-flame')}>
            {t('yearlySave', PRICING_VARS)}
          </span>
        )}
      </button>
    );
  };

  const paidCard = (plan: PaidPlan) => {
    // The reader's own plan is the highlighted card once there is one.
    const highlighted = currentCard ? currentCard === plan : plan === 'builder';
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
            t('business.features.posts'),
            t('business.features.analytics'),
            t('business.features.caps'),
            yearly
              ? t('business.features.extraYearly', PRICING_VARS)
              : t('business.features.extraMonthly', PRICING_VARS),
          ];
    return (
      <div
        className={raisedCardClass(
          cn(
            'flex flex-col gap-6 rounded-[4px] px-5 py-6 sm:px-9 sm:py-9',
            highlighted ? 'bg-flame-tint' : 'bg-paper'
          )
        )}
      >
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className={EYEBROW}>{t(`${plan}.name`)}</span>
            <span className={cn(resolving && 'invisible')}>
              {currentBadge(plan)}
              {highlighted && !currentCard && (
                <span className="font-mono text-[10px] font-semibold tracking-[1px] uppercase text-flame">
                  {t('builder.badge')}
                </span>
              )}
            </span>
          </div>
          <span className="flex items-end gap-1.5 flex-wrap">
            <span className="font-ibm-plex text-[48px] lg:text-[56px] leading-none font-bold tabular-nums text-ink">
              ${yearly ? price.yearMonthly : price.month}
            </span>
            <span className="font-sans text-[14px] lg:text-[16px] text-ink-soft pb-1">{t('perMonth')}</span>
          </span>
          <span className="font-sans text-[12.5px] text-[#8C857D] min-h-[18px]">
            {yearly ? t('billedYearly', { total: price.year }) : t('billedMonthly')}
          </span>
          <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t(`${plan}.tagline`, PRICING_VARS)}</p>
        </div>
        <FeatureList tone="paid" items={features} />
        <div className={cn('mt-auto flex flex-col gap-2', resolving && 'invisible')}>
          <Link
            href={action.href}
            className={raisedClass(
              highlighted ? 'primary' : 'neutral',
              'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold'
            )}
          >
            {action.label}
            <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
          {/* "Start free" and "cancel any time" speak to someone not yet signed up. */}
          {!signedInOnPlans && (
            <span className="font-sans text-[12.5px] text-[#8C857D] text-center">{t(`${plan}.reassure`, PRICING_VARS)}</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex justify-center lg:justify-end">
        <div role="radiogroup" aria-label={t('intervalLabel')} className="flex gap-1 p-1 border-[1.5px] border-ink rounded-[4px] bg-paper">
          {toggle('month')}
          {toggle('year')}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Free */}
        <div className={raisedCardClass('flex flex-col gap-6 rounded-[4px] bg-paper px-5 py-6 sm:px-9 sm:py-9')}>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <span className={EYEBROW}>{t('free.name')}</span>
              <span className={cn(resolving && 'invisible')}>{currentBadge('free')}</span>
            </div>
            <span className="flex items-end gap-1.5">
              <span className="font-ibm-plex text-[48px] lg:text-[56px] leading-none font-bold tabular-nums text-[#2F7D4F]">
                $0
              </span>
              <span className="font-sans text-[14px] lg:text-[16px] text-ink-soft pb-1">{t('perMonth')}</span>
            </span>
            <span className="font-sans text-[12.5px] text-[#8C857D] min-h-[18px]">{t('free.noCard')}</span>
            <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t('free.tagline')}</p>
          </div>
          <FeatureList
            tone="free"
            items={(['accounts', 'posts', 'ai', 'workspaces', 'caps'] as const).map((key) =>
              t(`free.features.${key}`, PRICING_VARS)
            )}
          />
          <div className={cn('mt-auto flex flex-col gap-2', resolving && 'invisible')}>
            {plans && tier !== 'comped' ? (
              <Link
                href="/billing"
                className={raisedClass('neutral', 'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold')}
              >
                {paidTier ? tPlans('moveToFree') : tPlans('manage')}
              </Link>
            ) : (
              <StartLink
                label={t('free.cta')}
                className={raisedClass('neutral', 'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold')}
              />
            )}
            {!signedInOnPlans && (
              <span className="font-sans text-[12.5px] text-[#8C857D] text-center">{t('free.reassure')}</span>
            )}
          </div>
        </div>

        {paidCard('builder')}
        {paidCard('business')}
      </div>
      {/* No Agency plan exists yet: this card asks who wants one, and its
          clicks (AGENCY_PLAN_CLICKED) decide whether to build it. */}
      <Link
        href="/contact?topic=sales&subject=Agency%20plan&from=agency_card"
        onClick={() => trackEvent(EVENTS.AGENCY_PLAN_CLICKED, { interval })}
        className={raisedCardClass(
          'group flex flex-col gap-4 rounded-[4px] bg-paper px-5 py-6 sm:px-9 sm:py-7 md:flex-row md:items-center md:justify-between'
        )}
      >
        <div className="flex flex-col gap-1.5 max-w-[640px]">
          <span className={EYEBROW}>{t('agency.name')}</span>
          <span className="font-sans text-[18px] font-semibold text-ink">{t('agency.tagline', PRICING_VARS)}</span>
          <span className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t('agency.body')}</span>
        </div>
        <span
          className={raisedClass(
            'neutral',
            'shrink-0 justify-center gap-2 px-5 py-[13px] rounded-[4px] font-sans text-[15px] font-semibold'
          )}
        >
          {t('agency.cta')}
          <ArrowRight className="w-4 h-4" aria-hidden />
        </span>
      </Link>
      <p className="font-sans text-[12.5px] text-[#8C857D] text-center lg:text-right">{t('taxNote')}</p>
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
