'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Minus, Plus, Check, Infinity as InfinityIcon, Sparkles, Undo2, UserRound } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';
import { Anty } from '@/components/brand/anty';
import { StartLink } from '@/components/marketing/start-link';
import { cn } from '@/lib/utils';
import { FREE_ACCOUNT_ALLOWANCE, SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

/**
 * Slots drawn in the row. A drawing length, NOT a limit: the stepper goes to
 * the self-serve ceiling and anything past the row reads as "+N more". Fewer on
 * a phone, where ten would be too narrow to carry a label.
 */
const SLOTS_WIDE = 10;
const SLOTS_NARROW = 6;
/**
 * Where the stepper opens: on the free allowance, so the first number anyone
 * sees is $0.
 *
 * The canvas opens at 7 to show the bar part-filled, which reads well as a
 * still image and badly as a landing: the first thing a visitor would see is a
 * $25 bill they never asked for. Starting at the allowance means the page opens
 * on what it is actually offering — two accounts, free — and the cost only
 * appears once they reach for a third.
 */
const DEFAULT_ACCOUNTS = FREE_ACCOUNT_ALLOWANCE;
const PRICE_LIST_ROWS = [1, 2, 3, 5, 7, 10, 25];

// #8C857D ("muted") and #D8D3C9 ("hairline-strong") are the two canvas tokens
// with no entry in the surface palette, so they are written as literal
// arbitrary values below. They cannot be hoisted into constants and
// interpolated: Tailwind's JIT scans source text for whole class names, so
// `text-[${MUTED}]` matches nothing and silently renders unstyled.

export function priceFor(accounts: number) {
  return Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE) * ACCOUNT_PRICE_USD;
}

export interface PricingCalculatorLabels {
  calcLabel: string;
  /** "account" / "accounts" under the count. */
  unit: (count: number) => string;
  /** What counts as an account, under the question. */
  hint: string;
  free: string;
  priceEyebrow: string;
  perMonth: string;
  /** Takes the billed count — it moves with the stepper. */
  formulaPaid: (count: number) => string;
  formulaTotal: (total: number) => string;
  total: string;
  /** Inside the allowance there is no bill to break down; this says so. */
  freeNote: (count: number) => string;
  cta: string;
  reassure: string;
  /** How many accounts run past the end of the row. */
  more: (count: number) => string;
  decrease: string;
  increase: string;
  features: { title: string; sub: string }[];
  listEyebrow: string;
  listAccounts: (n: number) => string;
  listFree: string;
  listCeiling: string;
  listCeilingValue: string;
  listNote: string;
}

/**
 * Labels resolved where the calculator is used. A hook rather than a prop
 * bag built by each caller, so the landing and /pricing cannot drift.
 */
export function usePricingCalculatorLabels(): PricingCalculatorLabels {
  const t = useTranslations('aiNative.pricingPage');
  return {
    calcLabel: t('calculator.label'),
    unit: (count: number) => t('calculator.unit', { count }),
    hint: t('calculator.hint', { free: FREE_ACCOUNT_ALLOWANCE }),
    free: t('calculator.free'),
    priceEyebrow: t('calculator.priceEyebrow'),
    perMonth: t('calculator.perMonth'),
    formulaPaid: (count: number) =>
      t('calculator.formulaPaid', { count, price: ACCOUNT_PRICE_USD }),
    formulaTotal: (total: number) => t('calculator.formulaTotal', { total }),
    total: t('calculator.total'),
    freeNote: (count: number) => t('calculator.freeNote', { count }),
    cta: t('calculator.cta'),
    reassure: t('calculator.reassure'),
    more: (count: number) => t('calculator.more', { count }),
    decrease: t('calculator.decrease'),
    increase: t('calculator.increase'),
    features: (['posts', 'ai', 'leave'] as const).map((key) => ({
      title: t(`calculator.features.${key}.title`),
      sub: t(`calculator.features.${key}.sub`),
    })),
    listEyebrow: t('priceList.eyebrow'),
    listAccounts: (n: number) => t('priceList.accounts', { count: n }),
    listFree: t('priceList.free'),
    listCeiling: t('priceList.ceiling', { ceiling: SELF_SERVE_ACCOUNT_CEILING }),
    listCeilingValue: t('priceList.ceilingValue'),
    listNote: t('priceList.note', { price: ACCOUNT_PRICE_USD }),
  };
}

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]';
const FEATURE_ICONS = [InfinityIcon, Sparkles, Undo2];

/**
 * One control, one price, one button.
 *
 * Built from "Pricing v2" in `antwork.pen` (2026-10-09): the question and a
 * stepper on the left, with a row of account slots that shows the rule (first
 * two free, then $5 each); the price, its breakdown and the only CTA on the
 * right. Every slot carries the same person glyph rather than a platform logo,
 * so nothing suggests one network is free and another is not.
 *
 * It opens inside the allowance, so the first number anyone sees is $0 and the
 * panel celebrates instead of billing. Anty stands on the card's top edge above
 * the price: cheering while the bill is $0, carrying once there is one.
 */
export function PricingCalculator({ labels }: { labels: PricingCalculatorLabels }) {
  const [accounts, setAccounts] = useState(DEFAULT_ACCOUNTS);
  // What is being typed, when that differs from the committed number. Without
  // it the field cannot be cleared: a controlled input bound straight to
  // `accounts` re-renders the old value on the keystroke that empties it.
  const [draft, setDraft] = useState<string | null>(null);
  const billed = Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE);
  const total = priceFor(accounts);
  const isFree = total === 0;
  const clamp = (n: number) => Math.min(SELF_SERVE_ACCOUNT_CEILING, Math.max(1, n));

  // `ph-no-rageclick`: tapping a stepper five times fast is how you get from 2
  // to 7 accounts, not frustration. Six rage clicks on 2026-10-09 were these
  // two buttons and nothing else.
  const stepBtn = (primary: boolean) =>
    raisedClass(
      primary ? 'primary' : 'neutral',
      'ph-no-rageclick w-[52px] h-[52px] shrink-0 justify-center rounded-[4px] p-0 disabled:opacity-40 disabled:pointer-events-none'
    );

  return (
    <div className="w-full">
      <div className="flex justify-center lg:justify-end lg:pr-[158px] h-[96px] items-end">
        <Anty pose={isFree ? 'cheer' : 'carrying'} height={isFree ? 92 : 88} />
      </div>
      <div className={raisedCardClass('grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] rounded-[4px] bg-paper overflow-hidden')}>
        <div className="flex flex-col gap-[22px] px-5 py-6 sm:px-10 sm:py-9">
          <div className="flex flex-col gap-2 text-center lg:text-left">
            <h3 className="font-ibm-plex text-[18px] md:text-[22px] font-semibold text-ink">{labels.calcLabel}</h3>
            <p className="font-sans text-[13.5px] leading-[1.5] text-ink-soft">{labels.hint}</p>
          </div>

          <div className="flex items-center justify-center lg:justify-start gap-5">
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n - 1))}
              disabled={accounts <= 1}
              aria-label={labels.decrease}
              className={stepBtn(false)}
            >
              <Minus className="w-5 h-5" strokeWidth={2.5} />
            </button>
            <label className="flex flex-col items-center w-[110px]">
              {/* `!` because globals.css forces every input to 16px below `sm`
                  to stop iOS zooming on focus. That only bites below 16px, so
                  a 52px count is safe to exempt. */}
              <input
                type="text"
                inputMode="numeric"
                value={draft ?? String(accounts)}
                aria-label={labels.calcLabel}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '');
                  setDraft(digits);
                  if (digits) setAccounts(clamp(parseInt(digits, 10)));
                }}
                onBlur={() => setDraft(null)}
                className="w-full text-center bg-transparent font-ibm-plex !text-[52px] md:!text-[56px] leading-none font-bold text-ink tabular-nums outline-none rounded-[4px] focus:bg-band"
              />
              <span className="font-mono text-[11px] tracking-[1px] text-[#8C857D]">{labels.unit(accounts)}</span>
            </label>
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n + 1))}
              disabled={accounts >= SELF_SERVE_ACCOUNT_CEILING}
              aria-label={labels.increase}
              className={stepBtn(true)}
            >
              <Plus className="w-5 h-5" strokeWidth={2.5} />
            </button>
          </div>

          <div className="flex items-stretch gap-1.5 sm:gap-2" aria-hidden>
            {Array.from({ length: SLOTS_WIDE }, (_, i) => {
              const slot = i + 1;
              const free = slot <= FREE_ACCOUNT_ALLOWANCE;
              const paid = !free && slot <= accounts;
              return (
                <div
                  key={slot}
                  className={cn(
                    'flex-1 min-w-0 h-[46px] sm:h-[56px] flex-col items-center justify-center gap-[3px] rounded-[6px] transition-colors',
                    slot > SLOTS_NARROW ? 'hidden sm:flex' : 'flex',
                    free && 'bg-[#E8F3EC] border-[1.5px] border-[#2F7D4F] text-[#2F7D4F]',
                    paid && 'bg-flame border-[1.5px] border-ink text-white',
                    !free && !paid && 'border border-[#D8D3C9] text-[#D8D3C9]'
                  )}
                >
                  {free || paid ? (
                    <>
                      <UserRound className="w-[15px] h-[15px]" strokeWidth={2.25} />
                      <span className={free ? 'font-mono text-[8.5px] font-bold tracking-[0.6px] uppercase' : 'font-ibm-plex text-[12px] font-bold'}>
                        {free ? labels.free : `$${ACCOUNT_PRICE_USD}`}
                      </span>
                    </>
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                </div>
              );
            })}
          </div>
          {accounts > SLOTS_NARROW && (
            <span className={cn('-mt-3 self-end font-mono text-[12px] font-semibold text-ink', accounts <= SLOTS_WIDE && 'sm:hidden')}>
              <span className="sm:hidden">{labels.more(accounts - SLOTS_NARROW)}</span>
              {accounts > SLOTS_WIDE && <span className="hidden sm:inline">{labels.more(accounts - SLOTS_WIDE)}</span>}
            </span>
          )}

          <ul className="hidden lg:grid grid-cols-3 gap-3 pt-5 mt-auto border-t border-rule">
            {labels.features.map((feature, i) => {
              const Icon = FEATURE_ICONS[i];
              return (
                <li key={feature.title} className="flex items-center gap-2.5 min-w-0">
                  <span className="flex w-[34px] h-[34px] shrink-0 items-center justify-center rounded-[6px] bg-flame-tint">
                    <Icon className="w-4 h-4 text-flame" aria-hidden />
                  </span>
                  <span className="flex flex-col min-w-0">
                    <span className="font-sans text-[13.5px] font-semibold text-ink">{feature.title}</span>
                    <span className="font-sans text-[12px] text-ink-muted">{feature.sub}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div
          className={cn(
            'flex flex-col justify-center gap-4 px-5 py-6 sm:px-9 sm:py-9 border-t-[1.5px] lg:border-t-0 lg:border-l-[1.5px] border-ink transition-colors',
            isFree ? 'bg-[#E8F3EC]' : 'bg-flame-tint'
          )}
        >
          <span className={cn(EYEBROW, 'hidden lg:block')}>{labels.priceEyebrow}</span>
          <div className="flex items-end justify-between gap-4 lg:flex-col lg:items-start">
            <span className="flex items-end gap-1.5">
              <span className={cn('font-ibm-plex text-[48px] lg:text-[64px] leading-none font-bold tabular-nums', isFree ? 'text-[#2F7D4F]' : 'text-ink')}>
                ${total}
              </span>
              <span className="font-sans text-[14px] lg:text-[16px] text-ink-soft pb-1">{labels.perMonth}</span>
            </span>
            {isFree ? (
              <p className="font-sans text-[13px] lg:text-[14px] leading-[1.45] text-ink max-w-[200px] lg:max-w-none text-right lg:text-left">
                {labels.freeNote(accounts)}
              </p>
            ) : (
              <>
                {/* Phone: the two operands beside the price. */}
                <span className="lg:hidden flex flex-col items-end font-sans text-[13px] font-semibold">
                  <span className="text-[#2F7D4F]">{labels.listAccounts(FREE_ACCOUNT_ALLOWANCE)} · {labels.listFree}</span>
                  <span className="text-ink">{labels.formulaPaid(billed)}</span>
                </span>
                {/* Wide: the receipt. */}
                <dl className="hidden lg:flex flex-col w-full font-sans text-[14px]">
                  <div className="flex justify-between py-[9px] border-b border-[#D8D3C9]">
                    <dt className="text-ink-soft">{labels.listAccounts(FREE_ACCOUNT_ALLOWANCE)}</dt>
                    <dd className="font-semibold text-[#2F7D4F]">{labels.listFree}</dd>
                  </div>
                  <div className="flex justify-between py-[9px] border-b border-[#D8D3C9]">
                    <dt className="text-ink-soft">{labels.formulaPaid(billed)}</dt>
                    <dd className="font-semibold text-ink tabular-nums">${total}</dd>
                  </div>
                  <div className="flex justify-between py-[9px] font-bold text-ink">
                    <dt>{labels.total}</dt>
                    <dd className="tabular-nums">{labels.formulaTotal(total)}</dd>
                  </div>
                </dl>
              </>
            )}
          </div>

          <StartLink
            label={labels.cta}
            className={raisedClass('primary', 'w-full justify-center gap-2 px-5 py-[15px] rounded-[4px] font-sans text-[16px] font-semibold')}
          />
          <span className="font-sans text-[12.5px] text-[#8C857D] text-center">{labels.reassure}</span>

          <ul className="lg:hidden flex flex-col gap-2 pt-3.5 border-t border-[#D8D3C9]">
            {labels.features.map((feature) => (
              <li key={feature.title} className="flex items-center gap-2 font-sans text-[13px] text-ink">
                <Check className="w-3.5 h-3.5 shrink-0 text-[#2F7D4F]" strokeWidth={3} aria-hidden />
                <span>
                  <span className="font-semibold">{feature.title}</span> {feature.sub}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

/**
 * The entire price list, as one strip. Short enough to print in full, which is
 * the claim: there is no footnote you have not been shown. /pricing shows it
 * under the calculator; the landing links there instead.
 */
export function PriceList({ labels }: { labels: PricingCalculatorLabels }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <span className={EYEBROW}>{labels.listEyebrow}</span>
        <span className="font-sans text-[12.5px] text-ink-muted">{labels.listNote}</span>
      </div>
      <div className={raisedCardClass('grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 rounded-[4px] bg-paper overflow-hidden')}>
        {PRICE_LIST_ROWS.map((n) => {
          const price = priceFor(n);
          return (
            <div key={n} className="flex flex-col gap-1 px-4 py-3.5 border-b border-r border-rule">
              <span className="font-sans text-[12px] text-ink-muted">{labels.listAccounts(n)}</span>
              <span className={cn('font-ibm-plex text-[18px] font-bold tabular-nums', price === 0 ? 'text-[#2F7D4F]' : 'text-ink')}>
                {price === 0 ? labels.listFree : `$${price}`}
              </span>
            </div>
          );
        })}
        {/* The one cell that is not a price. Past the ceiling an unattended
            card stops being the right way to buy, so the list ends in a person. */}
        <Link href="/contact" className="group flex flex-col gap-1 px-4 py-3.5 border-b border-rule hover:bg-band transition-colors">
          <span className="font-sans text-[12px] text-ink-muted">{labels.listCeiling}</span>
          <span className="font-ibm-plex text-[18px] font-bold text-ink group-hover:text-flame transition-colors">
            {labels.listCeilingValue}
          </span>
        </Link>
      </div>
    </div>
  );
}
