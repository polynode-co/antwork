'use client';

import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Info, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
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
    <TooltipProvider delayDuration={150}>
      <section className="flex flex-col items-center gap-4">
        <BracketLabel>{t('eyebrow')}</BracketLabel>
        <h2 className="text-center font-ibm-plex text-[30px] font-light text-ink md:text-[40px]">{t('title')}</h2>
        <p className="font-sans text-[12.5px] text-ink-soft md:hidden">{t('swipeHint')}</p>
        {/* From lg the table fits the page, so it drops its sideways scroll box and
            the plan header can pin under the site header (64px) while the rows
            scroll; a sticky row cannot stick to the page from inside a scroller.
            Below lg the table still scrolls sideways and the header scrolls with it. */}
        {/* `relative`: the cells' sr-only labels are absolutely positioned; without a
            positioned ancestor inside the scroller they escape it and widen the page. */}
        <div className="relative mt-6 w-full overflow-x-auto pb-2 lg:overflow-visible">
          <div className="min-w-max md:min-w-[840px]">
            <div className={cn(GRID, 'items-stretch pb-3 lg:sticky lg:top-16 lg:z-20 lg:bg-paper lg:pt-3')}>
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
    </TooltipProvider>
  );
}

function CompareLine({ row, featured }: { row: CompareRow; featured: CardPlan | null }) {
  const t = useTranslations('aiNative.pricingPage.compare');
  const label = t(`rows.${row.key}.label`, { count: NETWORK_COUNT });
  const hint = t(`rows.${row.key}.hint`);
  return (
    <div className={GRID}>
      <div className={cn('flex flex-col justify-center py-2.5 pr-2', STICKY_LABEL)}>
        <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink md:text-[13.5px]">
          {label}
          <RowHint label={t('values.moreInfo', { row: label })} hint={hint} />
        </span>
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

/**
 * The info icon's tooltip. Hover and keyboard focus open it on a desktop
 * (Radix); a tap toggles it on a phone, where hover never fires, and Escape or
 * a tap anywhere else closes it. The box is portalled, so the table's
 * horizontal scroller cannot clip it and it floats over the sticky label
 * column without moving anything.
 */
function RowHint({ label, hint }: { label: string; hint: string }) {
  const [open, setOpen] = useState(false);
  // Radix closes an open tooltip on pointerdown, before the click lands, so
  // the press records what the click should do: a mouse click keeps the box
  // its hover opened, a tap toggles it. A keyboard click has no press.
  const pressed = useRef<'mouse' | 'tapWhileOpen' | 'tapWhileClosed' | null>(null);
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary) return;
    pressed.current = event.pointerType === 'mouse' ? 'mouse' : open ? 'tapWhileOpen' : 'tapWhileClosed';
  };
  const onClick = (event: MouseEvent<HTMLButtonElement>) => {
    // Skips Radix's own close-on-click, so a tap can open it.
    event.preventDefault();
    const press = pressed.current;
    pressed.current = null;
    if (press === 'mouse') setOpen(true);
    else if (press === 'tapWhileOpen') setOpen(false);
    else if (press === 'tapWhileClosed') setOpen(true);
    else setOpen((v) => !v);
  };
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onPointerDown={onPointerDown}
          onClick={onClick}
          className="text-[#8C857D] hover:text-ink focus-visible:text-ink focus-visible:outline-none"
        >
          <Info className="h-3.5 w-3.5" aria-hidden />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="top"
        align="start"
        collisionPadding={12}
        className="max-w-[260px] rounded-none border-[1.5px] border-ink bg-paper px-3 py-2 font-sans text-[12px] leading-[1.45] text-ink shadow-none"
      >
        {hint}
      </TooltipContent>
    </Tooltip>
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
