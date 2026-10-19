'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { ArrowRight, Check } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';
import { StartLink } from '@/components/marketing/start-link';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';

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

function FeatureList({ items, tone }: { items: string[]; tone: 'free' | 'pro' }) {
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

/**
 * Free and Pro, side by side, with the monthly/yearly switch on Pro.
 *
 * Replaces the per-account calculator: there is no arithmetic left to work out,
 * so the page states two prices and what each one covers. Free's CTA is the
 * same `StartLink` the calculator carried; Pro's goes to `/pricing?start=pro`,
 * which `ProCheckoutStarter` turns into checkout for a signed-in reader and a
 * sign-in for everyone else.
 */
export function PlanCards() {
  const t = useTranslations('aiNative.pricingPage.plans');
  const [interval, setBillingInterval] = useState<Interval>('month');
  const yearly = interval === 'year';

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
      </button>
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {/* Free */}
      <div className={raisedCardClass('flex flex-col gap-6 rounded-[4px] bg-paper px-5 py-6 sm:px-9 sm:py-9')}>
        <div className="flex flex-col gap-2">
          <span className={EYEBROW}>{t('free.name')}</span>
          <span className="flex items-end gap-1.5">
            <span className="font-ibm-plex text-[48px] lg:text-[56px] leading-none font-bold tabular-nums text-[#2F7D4F]">
              $0
            </span>
            <span className="font-sans text-[14px] lg:text-[16px] text-ink-soft pb-1">{t('perMonth')}</span>
          </span>
          <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t('free.tagline')}</p>
        </div>
        <FeatureList
          tone="free"
          items={(['accounts', 'posts', 'workspaces', 'ai', 'caps'] as const).map((key) =>
            t(`free.features.${key}`, PRICING_VARS)
          )}
        />
        <div className="mt-auto flex flex-col gap-2">
          <StartLink
            label={t('free.cta')}
            className={raisedClass('neutral', 'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold')}
          />
          <span className="font-sans text-[12.5px] text-[#8C857D] text-center">{t('free.reassure')}</span>
        </div>
      </div>

      {/* Pro */}
      <div className={raisedCardClass('flex flex-col gap-6 rounded-[4px] bg-flame-tint px-5 py-6 sm:px-9 sm:py-9')}>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <span className={EYEBROW}>{t('pro.name')}</span>
            <div role="radiogroup" aria-label={t('intervalLabel')} className="flex gap-1 p-1 border-[1.5px] border-ink rounded-[4px] bg-paper">
              {toggle('month')}
              {toggle('year')}
            </div>
          </div>
          <span className="flex items-end gap-1.5 flex-wrap">
            <span className="font-ibm-plex text-[48px] lg:text-[56px] leading-none font-bold tabular-nums text-ink">
              ${yearly ? PRICING_VARS.yearly : PRICING_VARS.price}
            </span>
            <span className="font-sans text-[14px] lg:text-[16px] text-ink-soft pb-1">
              {yearly ? t('perYear') : t('perMonth')}
            </span>
            {yearly && (
              <span className="font-mono text-[11px] font-semibold tracking-[0.6px] uppercase text-flame pb-1.5 ml-1">
                {t('yearlySaving')}
              </span>
            )}
          </span>
          <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t('pro.tagline', PRICING_VARS)}</p>
        </div>
        <FeatureList
          tone="pro"
          items={[
            t('pro.features.accounts', PRICING_VARS),
            t('pro.features.posts'),
            t('pro.features.caps'),
            t('pro.features.workspaces'),
            yearly ? t('pro.features.extraYearly', PRICING_VARS) : t('pro.features.extraMonthly', PRICING_VARS),
          ]}
        />
        <div className="mt-auto flex flex-col gap-2">
          <Link
            href="/pricing?start=pro"
            className={raisedClass('primary', 'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold')}
          >
            {t('pro.cta')}
            <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
          <span className="font-sans text-[12.5px] text-[#8C857D] text-center">{t('pro.reassure', PRICING_VARS)}</span>
        </div>
      </div>
    </div>
  );
}

/**
 * Under the cards: the trial, then what the price list holds past Pro's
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
