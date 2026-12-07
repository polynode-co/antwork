'use client';

import { useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Check, Info, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { PlanMark } from './plan-mark';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { PLAN_COPY_VARS, usd } from '@/lib/billing/plan-copy-vars';
import { PLAN_CURRENCIES, money, type PlanCurrency } from '@/lib/billing/currency';
import { BracketLabel } from './plan-card';
import { PlanHeaderAction, useFeaturedPlan } from './plan-cards';
import { CARD_PLANS, usePlanCopy, planIndex } from './plan-copy';
import { AGENCY_ROW_KEYS, compareRows, networkCount, type CompareCell, type CompareRow } from './compare-rows';
import { planCardPrice, type CardPlan, type Interval } from './plan-prices';
import { PlanActionButton, type PlanAction } from '@/components/billing/plan-action';

/** The rows in each currency the plans are priced in: only the price cells differ. */
const ROWS_BY_CURRENCY = Object.fromEntries(
  PLAN_CURRENCIES.map((currency) => {
    const rows = compareRows(currency);
    return [
      currency,
      {
        main: rows.filter((row) => !AGENCY_ROW_KEYS.includes(row.key)),
        agency: rows.filter((row) => AGENCY_ROW_KEYS.includes(row.key)),
      },
    ];
  })
) as Record<PlanCurrency, { main: CompareRow[]; agency: CompareRow[] }>;
// On a phone the label column narrows and stays pinned while the plans
// scroll beside it; from md up every column fits.
const GRID =
  'grid grid-cols-[132px_repeat(5,150px)] md:grid-cols-[minmax(200px,1.3fr)_repeat(5,minmax(132px,1fr))]';
/** The pinned label cell: opaque so the scrolling plan cells pass under it. */
const STICKY_LABEL = 'sticky left-0 z-10 md:static md:z-auto';
/** Billing's grid: a narrower label column so five plans fit Settings' column. */
const BILLING_GRID = 'grid grid-cols-[132px_repeat(5,150px)] md:grid-cols-[164px_repeat(5,minmax(116px,1fr))]';

/**
 * "Every plan, side by side", from the Pencil frame "PRICING — Alt C ·
 * Table-first" (`qCXBb`): one bordered table whose header row is the plans
 * themselves (name, tagline, price, button), accounts as large numbers on the
 * first row, and the Agency-only rows in a shaded band at the foot. Every
 * value comes from `compareRows()`, which reads `PLANS`; nothing is typed in.
 * Wide on purpose; on a phone it scrolls sideways inside its own box.
 *
 * `billing` is Settings · Plan & billing's copy: the same table and rows, in
 * the app's quieter frame (thin rule, no offset shadow), no heading, the
 * person's own plan tinted with a "Your plan" tag, the dark column on the plan
 * a link or limit pointed at, and each column's action (switch, checkout,
 * move to Free, with their confirms) in its header.
 */
export interface PlanCompareBilling {
  current: CardPlan | null;
  highlighted: CardPlan | null;
  actionFor: (plan: CardPlan) => PlanAction | null;
  /** The yearly offer's percent, applied to the yearly price as on the plan box. */
  offerPercent: number | null;
  yourPlanLabel: string;
  /** "$90 the first year, then $180", under a yearly price with the offer applied. */
  firstYearLine: (first: string, full: string) => string;
  /**
   * "Yearly saves $48" under a paid plan's price (`trial-price-copy`), or
   * null for none. Absent: no row, as before the flag.
   */
  yearlySavingLine?: (plan: CardPlan) => string | null;
}

export function PlanCompare({ interval, billing }: { interval: Interval; billing?: PlanCompareBilling }) {
  const t = useTranslations('aiNative.pricingPage.compare');
  const copy = usePlanCopy();
  const paidFeatured = useFeaturedPlan();
  const embedded = Boolean(billing);
  // On /pricing the dark column is the plan the visitor pays for; in billing it
  // is the one they were sent to look at, and their own plan is tinted instead.
  const featured = billing ? billing.highlighted : paidFeatured;
  const tinted = billing ? billing.current : featured;
  const { main: MAIN_ROWS, agency: AGENCY_ROWS } = ROWS_BY_CURRENCY[copy.currency];

  return (
    <TooltipProvider delayDuration={150}>
      <section className="flex flex-col items-center gap-4">
        {!embedded && (
          <>
            <BracketLabel>{t('eyebrow')}</BracketLabel>
            <h2 className="text-center font-ibm-plex text-[30px] font-light text-ink md:text-[40px]">{t('title')}</h2>
          </>
        )}
        <p data-md-skip className="font-sans text-[12.5px] text-ink-soft md:hidden">{t('swipeHint')}</p>
        {/* From lg the table fits the page, so it drops its sideways scroll box and
            the plan header can pin under the site header (64px) while the rows
            scroll; a sticky row cannot stick to the page from inside a scroller.
            Below lg the table still scrolls sideways and the header scrolls with it. */}
        {/* `relative`: the cells' sr-only labels are absolutely positioned; without a
            positioned ancestor inside the scroller they escape it and widen the page.
            The right and bottom padding leave room for the table's offset shadow. */}
        <div className="relative mt-6 w-full overflow-x-auto pr-[6px] pb-[8px] lg:overflow-visible">
          {/* A grid of divs, so the table, row and cell roles say what it is: to a
              screen reader, and to the page's Markdown twin (#3295), which reads
              them as a table. */}
          <div
            role="table"
            aria-label={embedded ? undefined : t('title')}
            className={cn(
              'min-w-max bg-white',
              embedded ? 'md:min-w-0' : 'md:min-w-[860px]',
              embedded
                ? 'overflow-hidden rounded-[6px] border border-rule'
                : 'border-[1.5px] border-ink shadow-[5px_5px_0_0_theme(colors.ink.DEFAULT)]'
            )}
          >
            <div
              role="row"
              className={cn(
                embedded ? BILLING_GRID : GRID,
                'items-stretch bg-white',
                embedded ? 'border-b border-rule' : 'border-b-[1.5px] border-ink',
                !embedded && 'lg:sticky lg:top-16 lg:z-20'
              )}
            >
              <div role="columnheader" className={cn('flex flex-col justify-end gap-1.5 bg-white p-4 md:p-6', STICKY_LABEL)}>
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-ink">
                  [{t('plans', { count: CARD_PLANS.length })}]
                </span>
                <span className="font-sans text-[12px] text-[#777] md:text-[13px]">
                  {t('yearlySaves', PLAN_COPY_VARS)}
                </span>
              </div>
              {CARD_PLANS.map((plan) => {
                const dark = plan === featured;
                const mine = embedded && plan === billing?.current;
                const price = planCardPrice(
                  plan,
                  interval,
                  billing && plan !== 'free' && interval === 'year' ? billing.offerPercent : null,
                  copy.currency
                );
                const action = billing?.actionFor(plan) ?? null;
                const muted = dark ? 'text-[#A8A39A]' : 'text-[#777]';
                return (
                  <div
                    key={plan}
                    role="columnheader"
                    className={cn(
                      'flex flex-col border-l border-rule px-3 pt-5 pb-4 md:px-[18px] md:pt-6 md:pb-[22px]',
                      dark ? 'bg-ink text-paper' : mine ? 'bg-flame-tint text-ink' : 'bg-white text-ink'
                    )}
                  >

                    {/* Billing marks the person's own plan on a row of its own. Every
                        column keeps the row, so the names and prices still line up. */}
                    {embedded && (
                      <span className="mb-2 flex h-[18px] items-center">
                        {mine && (
                          <span className="rounded-[4px] border border-flame/30 px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.12em] text-flame">
                            {billing?.yourPlanLabel}
                          </span>
                        )}
                      </span>
                    )}
                    <span className="flex items-start justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <PlanMark plan={plan} size={20} />
                        <span className="font-sans text-[16px] font-semibold md:text-[17px]">{copy.name(plan)}</span>
                      </span>
                      {!embedded && (
                        <span className={cn('pt-1 font-mono text-[10.5px] tracking-[0.08em]', dark ? 'text-[#6F6A62]' : 'text-[#B5AFA6]')} aria-hidden>
                          {planIndex(plan)}
                        </span>
                      )}

                    </span>
                    <span className={cn('min-h-[34px] pt-0.5 font-sans text-[12px] leading-[1.4]', muted)}>
                      {copy.tagline(plan)}
                    </span>
                    <span className="flex flex-wrap items-end gap-x-1 pt-4 pb-1">
                      <span className={cn('font-ibm-plex font-light leading-[1.08] tabular-nums', embedded ? 'text-[30px]' : 'text-[32px] lg:text-[40px] xl:text-[44px]')}>
                        {copy.money(price.price)}
                      </span>
                      <span className={cn('pb-[5px] font-sans text-[13px]', muted)}>
                        {plan === 'free' ? t('forever') : copy.t('perMonth')}
                      </span>
                      {price.was && (
                        <span className={cn('pb-[5px] font-sans text-[13px] line-through', muted)}>{copy.money(price.was)}</span>
                      )}
                    </span>
                    <span
                      className={cn(
                        'min-h-[15px] font-mono text-[10px] uppercase tracking-[0.06em]',
                        dark ? 'text-flame' : 'text-[#8C857D]'
                      )}
                    >
                      {plan === 'free'
                        ? copy.t('free.noCard')
                        : price.firstYear && billing
                          ? billing.firstYearLine(copy.money(price.firstYear), copy.money(price.yearTotal))
                          : interval === 'year'
                          ? copy.t('billedYearly', { total: copy.money(price.yearTotal) })
                          : copy.t('orYearly', { total: copy.money(price.yearTotal) })}
                    </span>
                    {/* Every column keeps the row, so the actions below still line up. */}
                    {billing?.yearlySavingLine && (
                      <span className={'min-h-[15px] pt-0.5 font-sans text-[11.5px] text-flame'}>
                        {billing.yearlySavingLine(plan)}
                      </span>
                    )}
                    {!embedded && (
                      <div data-md-skip className="mt-auto pt-5">
                        <PlanHeaderAction plan={plan} interval={interval} />
                      </div>
                    )}
                    {embedded && action && (
                      <div className="mt-auto flex flex-col gap-1.5 pt-4">
                        {/* Labels like "Get Business, 50% off" wrap inside the
                            button rather than spilling out of a narrow column. */}
                        <PlanActionButton action={action} className="h-auto min-h-8 w-full whitespace-normal px-2 py-1.5 text-center leading-[1.25]" />
                        {action.sub && (
                          <span className={cn('font-mono text-[9px] uppercase leading-[1.4] tracking-[0.1em]', dark ? 'text-[#A8A39A]' : 'text-ink-warm')}>
                            {action.sub}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {MAIN_ROWS.map((row) => (
              <CompareLine key={row.key} row={row} featured={tinted} band={false} grid={embedded ? BILLING_GRID : GRID} />
            ))}
            <div className="bg-band">
              <div className="px-4 pt-[18px] pb-2.5 md:px-6">
                {/* Pinned with the label column, so the band's title stays in view on a phone. */}
                <span className="sticky left-4 inline-flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.13em] text-flame">
                    [{copy.name('agency')}]
                  </span>
                  <span className="font-sans text-[13px] text-[#777]">{copy.tagline('agency')}</span>
                </span>
              </div>
              {AGENCY_ROWS.map((row) => (
                <CompareLine key={row.key} row={row} featured={tinted} band grid={embedded ? BILLING_GRID : GRID} />
              ))}
            </div>
          </div>
        </div>
      </section>
    </TooltipProvider>
  );
}

function CompareLine({ row, featured, band, grid = GRID }: { row: CompareRow; featured: CardPlan | null; band: boolean; grid?: string }) {
  const t = useTranslations('aiNative.pricingPage.compare');
  const label = t(`rows.${row.key}.label`, { count: networkCount() });
  const hint = t(`rows.${row.key}.hint`);
  const accounts = row.key === 'accounts';
  const line = band ? 'border-[#EDE8DF]' : 'border-rule';
  return (
    <div role="row" className={cn(grid, band ? 'border-t' : 'border-b', line)}>
      <div
        role="rowheader"
        className={cn(
          'flex items-center px-4 md:px-6',
          accounts ? 'min-h-16' : 'min-h-[46px]',
          band ? 'bg-band' : 'bg-white',
          STICKY_LABEL
        )}
      >
        <span
          className={cn(
            'flex items-center gap-1.5 py-2 font-sans text-[12.5px] text-ink md:text-[14px]',
            accounts && 'font-semibold'
          )}
        >
          {label}
          <RowHint label={t('values.moreInfo', { row: label })} hint={hint} />
        </span>
      </div>
      {CARD_PLANS.map((plan) => (
        <div
          key={plan}
          role="cell"
          className={cn(
            // No hover state: a cell does nothing when clicked, so it must not look
            // pressable (#3023). Only the header's buttons choose a plan.
            'relative flex items-center border-l px-3 py-2 md:px-[18px]',
            line,
            plan === featured && 'bg-flame-tint'
          )}
        >
          {accounts ? <AccountsValue cell={row.cells[plan]} /> : <CellValue cell={row.cells[plan]} accent={plan === featured} />}
        </div>
      ))}
    </div>
  );
}

/** The first row: each plan's accounts as a large number, Agency's extra-account price beside its own. */
function AccountsValue({ cell }: { cell: CompareCell }) {
  const tCard = useTranslations('aiNative.pricingPage.plans');
  const locale = useLocale();
  if (cell.kind !== 'number' && cell.kind !== 'then') return <CellValue cell={cell} accent={false} />;
  const count = cell.kind === 'number' ? cell.value : cell.accounts;
  return (
    <span className="flex flex-wrap items-end gap-x-1.5">
      <span className="font-ibm-plex text-[26px] leading-[1.08] text-ink tabular-nums md:text-[28px]">
        {new Intl.NumberFormat(locale).format(count)}
      </span>
      {cell.kind === 'then' && (
        <span className="pb-[3px] font-sans text-[12px] font-semibold text-flame">
          {tCard('agency.thenEach', { extra: money(cell.extra, locale, cell.currency) })}
        </span>
      )}
    </span>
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
  const text = 'font-sans text-[13px] font-medium text-ink';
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
          <Minus className="h-4 w-4 text-[#B5AFA6]" aria-hidden />
          <span className="sr-only">{t('notIncluded')}</span>
        </>
      );
    case 'number':
      return <span className={text}>{new Intl.NumberFormat(locale).format(cell.value)}</span>;
    case 'then':
      // Only the accounts row carries one, and it draws it itself (`AccountsValue`).
      return <span className={text}>{new Intl.NumberFormat(locale).format(cell.accounts)}</span>;
    case 'gb':
      return <span className={text}>{t('gb', { value: new Intl.NumberFormat(locale).format(cell.value) })}</span>;
    case 'days':
      return <span className={text}>{t('days', { value: new Intl.NumberFormat(locale).format(cell.value) })}</span>;
    case 'fairUse':
      return <span className={text}>{t('fairUse', { value: new Intl.NumberFormat(locale).format(cell.value) })}</span>;
    case 'xLinks':
      return (
        <span className={text}>
          {t('xLinks', {
            included: new Intl.NumberFormat(locale).format(cell.included),
            pack: cell.pack,
            // In the reader's locale and currency: "5,07 €" in es, not "5.07" (#3263).
            price: money(usd(cell.price), locale, cell.currency),
          })}
        </span>
      );
    case 'word':
      return <span className={text}>{t(cell.word)}</span>;
  }
}
