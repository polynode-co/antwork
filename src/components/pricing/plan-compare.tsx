'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Info, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';
import { BracketLabel } from './plan-card';
import { PlanHeaderAction, useFeaturedPlan } from './plan-cards';
import { CARD_PLANS, usePlanCopy } from './plan-copy';
import { NETWORK_COUNT, compareRows, type CompareCell, type CompareRow } from './compare-rows';
import { planCardPrice, type CardPlan, type Interval } from './plan-prices';

const ROWS = compareRows();
// On a phone the label column narrows and stays pinned while the plans
// scroll beside it; from md up every column fits.
const GRID =
  'grid grid-cols-[132px_repeat(5,112px)] md:grid-cols-[minmax(220px,1.5fr)_repeat(5,minmax(120px,1fr))] gap-x-1.5';
/** The pinned label cell: opaque so the scrolling plan cells pass under it. */
const STICKY_LABEL = 'sticky left-0 z-10 bg-paper md:static md:z-auto';

/**
 * "Every plan, side by side": the Pencil frame's compare table. Every value
 * comes from `compareRows()`, which reads `PLANS`; nothing here is typed in.
 * Wide on purpose; on a phone it scrolls sideways inside its own box.
 */
export function PlanCompare({ interval }: { interval: Interval }) {
  const t = useTranslations('aiNative.pricingPage.compare');
  const copy = usePlanCopy();
  const tCard = useTranslations('aiNative.pricingPage.plans');
  const featured = useFeaturedPlan();

  return (
    <section className="flex flex-col items-center gap-4">
      <BracketLabel>{t('eyebrow')}</BracketLabel>
      <h2 className="text-center font-ibm-plex text-[30px] font-light text-ink md:text-[40px]">{t('title')}</h2>
      <p className="font-sans text-[12.5px] text-ink-soft md:hidden">{t('swipeHint')}</p>
      <div className="mt-6 w-full overflow-x-auto pb-2">
        <div className="min-w-max md:min-w-[840px]">
          <div className={cn(GRID, 'items-stretch pb-3')}>
            <div className={cn('flex flex-col gap-1 pt-1', STICKY_LABEL)}>
              <span className="font-sans text-[14px] font-semibold text-ink">{t('plans')}</span>
              <span className="font-sans text-[12px] text-ink-soft">{t('yearlySaves', PLAN_COPY_VARS)}</span>
            </div>
            {CARD_PLANS.map((plan) => {
              const dark = plan === featured;
              const price = planCardPrice(plan, interval, null);
              return (
                <div
                  key={plan}
                  className={cn(
                    'flex flex-col gap-1.5 border-[1.5px] border-ink px-3 py-3',
                    dark ? 'bg-ink text-paper' : 'bg-white text-ink'
                  )}
                >
                  <span className="font-sans text-[14px] font-semibold">{copy.name(plan)}</span>
                  <span className="flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-ibm-plex text-[22px] font-light leading-none">${price.price}</span>
                    <span className={cn('font-sans text-[11px]', dark ? 'text-[#A8A39A]' : 'text-ink-soft')}>
                      {plan === 'free'
                        ? t('forever')
                        : interval === 'year'
                          ? `${tCard('perMonth')} · ${t('perYear', { total: price.yearTotal })}`
                          : tCard('perMonth')}
                    </span>
                  </span>
                  <div className="pt-1">
                    <PlanHeaderAction plan={plan} interval={interval} />
                  </div>
                </div>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            {ROWS.map((row) => (
              <CompareLine key={row.key} row={row} featured={featured} />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function CompareLine({ row, featured }: { row: CompareRow; featured: CardPlan | null }) {
  const t = useTranslations('aiNative.pricingPage.compare');
  const [open, setOpen] = useState(false);
  const label = t(`rows.${row.key}.label`, { count: NETWORK_COUNT });
  const hint = t(`rows.${row.key}.hint`);
  return (
    <div className={GRID}>
      <div className={cn('flex flex-col justify-center py-2.5 pr-2', STICKY_LABEL)}>
        <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink md:text-[13.5px]">
          {label}
          {/* A click, not a hover tooltip: hover never fires on a phone. */}
          <button
            type="button"
            aria-expanded={open}
            aria-label={t('values.moreInfo', { row: label })}
            title={hint}
            onClick={() => setOpen((v) => !v)}
            className="text-[#8C857D] hover:text-ink"
          >
            <Info className="h-3.5 w-3.5" aria-hidden />
          </button>
        </span>
        {open && <span className="pt-1 font-sans text-[12px] leading-[1.45] text-ink-soft">{hint}</span>}
      </div>
      {CARD_PLANS.map((plan) => (
        <div
          key={plan}
          className={cn(
            'flex items-center justify-center border border-rule px-2 py-2.5 text-center',
            plan === featured ? 'bg-flame-tint' : 'bg-band'
          )}
        >
          <CellValue cell={row.cells[plan]} accent={plan === featured} />
        </div>
      ))}
    </div>
  );
}

function CellValue({ cell, accent }: { cell: CompareCell; accent: boolean }) {
  const t = useTranslations('aiNative.pricingPage.compare.values');
  const locale = useLocale();
  const mono = 'font-mono text-[12.5px] text-ink';
  switch (cell.kind) {
    case 'yes':
      return (
        <>
          <Check className={cn('h-4 w-4', accent ? 'text-flame' : 'text-ink')} aria-hidden />
          <span className="sr-only">{t('included')}</span>
        </>
      );
    case 'no':
      return (
        <>
          <Minus className="h-3.5 w-3.5 text-[#B5AFA6]" aria-hidden />
          <span className="sr-only">{t('notIncluded')}</span>
        </>
      );
    case 'number':
      return <span className={mono}>{new Intl.NumberFormat(locale).format(cell.value)}</span>;
    case 'then':
      return <span className={mono}>{t('then', { accounts: cell.accounts, extra: cell.extra })}</span>;
    case 'word':
      return <span className={mono}>{t(cell.word)}</span>;
  }
}
