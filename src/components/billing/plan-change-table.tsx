'use client';

import { ArrowUpRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { CARD_PLANS, usePlanCopy } from '@/components/pricing/plan-copy';
import { planCardPrice, type CardPlan, type Interval } from '@/components/pricing/plan-prices';
import { PlanCompare } from '@/components/pricing/plan-compare';
import { PlanActionButton, type PlanAction } from './plan-action';

export { PlanActionButton, type PlanAction };
import { PLANS } from '@/lib/billing/entitlements';
import { cn } from '@/lib/utils';

/**
 * "Change plan" on Plan & billing (antwork.pen dGxDU / E2xkIC): the five
 * plans as one dense table, the monthly / yearly toggle above it, the plan
 * the person is on tinted, and each column's action at the foot. A phone gets
 * one row per plan (Kb5SV). Every figure is read from `PLANS` (plans.json).
 * The public /pricing page keeps its cards.
 */
export function PlanChangeTable({
  interval,
  offerPercent,
  current,
  highlighted,
  actionFor,
  yearlySavingLine,
}: {
  interval: Interval;
  /** "Yearly saves $48" per paid plan (`trial-price-copy`); absent, no line. */
  yearlySavingLine?: (plan: CardPlan) => string | null;
  /** The yearly offer's percent, shown as the yearly first-year price. */
  offerPercent: number | null;
  /** The tinted column: the plan paid for, the trial's, the comp's, or Free. */
  current: CardPlan | null;
  /** The column a `?plan=` link pointed at. */
  highlighted: CardPlan | null;
  actionFor: (plan: CardPlan) => PlanAction | null;
}) {
  const t = useTranslations('plans.billing.change');
  const tTier = useTranslations('plans.page.tier');
  const copy = usePlanCopy();
  const price = (plan: CardPlan) =>
    planCardPrice(plan, interval, plan !== 'free' && interval === 'year' ? offerPercent : null, copy.currency);

  const colClass = (plan: CardPlan) =>
    cn(plan === current && 'bg-flame-tint/60', plan === highlighted && plan !== current && 'bg-band');

  return (
    <>
      {/* Desktop: the public compare table, every row and hint, with each
          column's action in its header. */}
      <div className="hidden md:block">
        <PlanCompare
          interval={interval}
          billing={{
            current,
            highlighted,
            actionFor,
            offerPercent,
            yourPlanLabel: t('yourPlan'),
            firstYearLine: (first, full) => t('firstYearThen', { first, full }),
            yearlySavingLine,
          }}
        />
      </div>

      {/* Phone: one row per plan (Kb5SV). */}
      <div className="flex flex-col divide-y divide-rule overflow-hidden rounded-[6px] border border-rule bg-white md:hidden">
        {CARD_PLANS.map((plan) => {
          const action = actionFor(plan);
          const p = price(plan);
          const saving = yearlySavingLine?.(plan) ?? null;
          return (
            <div key={plan} className={cn('flex items-center gap-3 px-4 py-3', colClass(plan))}>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="font-sans text-[14px] font-semibold text-ink">{tTier(plan)}</span>
                  <span className="font-mono text-[11.5px] text-ink-soft">
                    {copy.money(p.price)}
                    {t('perMonthShort')}
                  </span>
                </span>
                <span className="truncate font-sans text-[12px] text-ink-muted">
                  {[
                    `${PLANS[plan].accounts} ${t('rows.accounts').toLowerCase()}`,
                    t('gb', { gb: PLANS[plan].mediaStorageGb }),
                  ].join(' · ')}
                </span>
                {saving && <span className="font-sans text-[11.5px] text-flame">{saving}</span>}
              </div>
              {action && action.tone !== 'current' && <PlanActionButton action={action} className="shrink-0" />}
              {action && action.tone === 'current' && (
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-flame">{action.label}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between md:gap-8">
        <p className="max-w-[640px] font-sans text-[12px] leading-[17px] text-ink-muted">{t('footnote', { currency: copy.currency })}</p>
        {/* Desktop already shows every plan's full comparison above; a phone
            gets the short list, so the full table is one link away. */}
        <Link
          href="/pricing"
          className="inline-flex shrink-0 items-center gap-1 font-sans text-[13px] font-medium text-ink hover:underline md:hidden"
        >
          {t('compareAll')}
          <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>
    </>
  );
}


/** Monthly / yearly as the design's segmented control, with the saving beside yearly. */
export function IntervalSwitch({
  value,
  onChange,
  save,
}: {
  value: Interval;
  onChange: (value: Interval) => void;
  save: string;
}) {
  const t = useTranslations('plans.billing.change');
  return (
    <div role="radiogroup" aria-label={t('title')} className="inline-flex items-center gap-0.5 rounded-[6px] border border-rule bg-band p-0.5">
      {(['month', 'year'] as const).map((option) => {
        const active = value === option;
        return (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-[5px] px-3 font-sans text-[12.5px] transition-colors',
              active ? 'border border-rule bg-white font-medium text-ink' : 'text-ink-soft hover:text-ink'
            )}
          >
            {option === 'month' ? t('monthly') : t('yearly')}
            {option === 'year' && <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-flame">{save}</span>}
          </button>
        );
      })}
    </div>
  );
}
