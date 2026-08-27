'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Minus, Plus, Check, ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { raisedCardClass, raisedClass } from '@/components/ui/raised-button';
import { FREE_ACCOUNT_ALLOWANCE, SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

/**
 * Slots drawn in the bar. A drawing length, NOT a limit.
 *
 * These were the same number, so the stepper stopped at 12 while the price list
 * beside it quoted 25 accounts and offered a conversation above 3,000. The bar
 * is a way of showing the rule, not the range of the product.
 */
const BAR_SLOTS = 12;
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
  free: string;
  priceEyebrow: string;
  perMonth: string;
  formulaFree: string;
  /** Takes the billed count — it moves with the stepper. */
  formulaPaid: (count: number) => string;
  formulaTotal: (total: number) => string;
  cta: string;
  /** How many accounts run past the end of the bar. */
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
 * The calculator's copy, read once and shared.
 *
 * Both surfaces that render the calculator — /pricing and the section on / —
 * take their labels from here rather than each mapping the translation keys
 * themselves. Two mappings is how one of them ends up a release behind.
 */
export function usePricingCalculatorLabels(): PricingCalculatorLabels {
  const t = useTranslations('aiNative.pricingPage');
  return {
    calcLabel: t('calculator.label'),
    free: t('calculator.free'),
    priceEyebrow: t('calculator.priceEyebrow'),
    perMonth: t('calculator.perMonth'),
    formulaFree: t('calculator.formulaFree', { free: FREE_ACCOUNT_ALLOWANCE }),
    formulaPaid: (count: number) =>
      t('calculator.formulaPaid', { count, price: ACCOUNT_PRICE_USD }),
    formulaTotal: (total: number) => t('calculator.formulaTotal', { total }),
    cta: t('calculator.cta', { free: FREE_ACCOUNT_ALLOWANCE }),
    more: (count: number) => t('calculator.more', { count }),
    decrease: t('calculator.decrease'),
    increase: t('calculator.increase'),
    features: (['posts', 'workspaces', 'platforms'] as const).map((key) => ({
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

/**
 * The calculator and the price list, side by side and sharing one count.
 *
 * They are one component because the list is not a static table — the row
 * matching the stepper is highlighted, so changing the count moves the
 * highlight. Split apart, that state would have to be lifted into the page.
 *
 * The bar is the argument the page is making: two slots that never cost
 * anything, then identical $5 slots, then the ones you have not bought, drawn
 * shorter and unbordered so they read as headroom rather than as a tier you
 * have failed to reach.
 */
export function PricingCalculator({ labels }: { labels: PricingCalculatorLabels }) {
  const [accounts, setAccounts] = useState(DEFAULT_ACCOUNTS);
  // What is being typed, when that differs from the committed number. Without
  // it the field cannot be cleared: a controlled input bound straight to
  // `accounts` re-renders the old value on the keystroke that empties it, so
  // backspacing does nothing and only select-all-then-type works.
  const [draft, setDraft] = useState<string | null>(null);
  const billed = Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE);
  const total = priceFor(accounts);
  const clamp = (n: number) => Math.min(SELF_SERVE_ACCOUNT_CEILING, Math.max(1, n));
  const overflow = accounts - BAR_SLOTS;

  const stepBtn =
    'w-[38px] h-[38px] flex items-center justify-center disabled:opacity-40 transition-colors';

  return (
    <div className="w-full flex flex-col lg:flex-row gap-7 items-stretch">
      <div className={raisedCardClass('flex-1 flex flex-col gap-[30px] p-8 md:p-10 rounded-[4px] bg-flame-tint')}>
        <div className="flex items-center justify-between gap-4">
          <span className={EYEBROW}>{labels.calcLabel}</span>
          <div className="flex items-stretch shrink-0 rounded-[4px] border-[1.5px] border-ink bg-paper overflow-hidden">
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n - 1))}
              disabled={accounts <= 1}
              aria-label={labels.decrease}
              className={`${stepBtn} border-r-[1.5px] border-ink text-ink hover:bg-band`}
            >
              <Minus className="w-[15px] h-[15px]" strokeWidth={2.5} />
            </button>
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
              className="w-[62px] h-[38px] text-center bg-transparent font-mono text-[18px] font-semibold text-ink tabular-nums outline-none focus:bg-band"
            />
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n + 1))}
              disabled={accounts >= SELF_SERVE_ACCOUNT_CEILING}
              aria-label={labels.increase}
              className={`${stepBtn} border-l-[1.5px] border-ink bg-flame text-white`}
            >
              <Plus className="w-[15px] h-[15px]" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        <div className="flex items-end gap-1.5">
          {Array.from({ length: BAR_SLOTS }, (_, i) => {
            const slot = i + 1;
            const isFree = slot <= FREE_ACCOUNT_ALLOWANCE;
            const isPaid = !isFree && slot <= accounts;
            const bought = isFree || isPaid;
            return (
              <div key={slot} className="flex-1 flex flex-col items-center gap-[9px]">
                <div
                  className={
                    bought
                      ? `w-full h-[56px] rounded-[3px] border-[1.5px] border-ink ${isFree ? 'bg-paper' : 'bg-flame'}`
                      : 'w-full h-[34px] rounded-[3px] bg-rule'
                  }
                />
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isFree ? 'font-semibold text-ink' : isPaid ? 'text-ink' : 'text-[#8C857D]'
                  }`}
                >
                  {isFree ? labels.free : isPaid ? `$${ACCOUNT_PRICE_USD}` : slot}
                </span>
              </div>
            );
          })}
          {overflow > 0 && (
            <div className="flex flex-col items-center gap-[9px] shrink-0 pl-1">
              <span className="h-[56px] flex items-end font-mono text-[13px] font-semibold text-ink">
                {labels.more(overflow)}
              </span>
              <span className="font-mono text-[10px] text-[#8C857D]">&nbsp;</span>
            </div>
          )}
        </div>

        <div className="w-full h-px bg-[#D8D3C9]" />

        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="flex flex-col gap-2">
            <span className={EYEBROW}>{labels.priceEyebrow}</span>
            <span className="flex items-end gap-2">
              <span className="font-ibm-plex text-[64px] leading-[64px] font-bold text-ink tabular-nums">
                ${total}
              </span>
              <span className="font-sans text-[17px] text-ink-soft">{labels.perMonth}</span>
            </span>
            {/* The arithmetic, written out. It is the entire pricing model and
                it fits on one line, which is the point being made. */}
            {/* At the allowance there is no sum to show — "2 accounts free
                + 0 × $5 = $0 / month" is arithmetic pretending to be an
                argument. The operands appear when they mean something. */}
            <span className="flex items-center gap-[7px] flex-wrap font-mono text-[13px]">
              <span className="font-semibold text-ink">{labels.formulaFree}</span>
              {billed > 0 && (
                <>
                  <span className="text-[#8C857D]">+</span>
                  <span className="font-semibold text-flame">{labels.formulaPaid(billed)}</span>
                  <span className="text-[#8C857D]">=</span>
                  <span className="font-semibold text-ink">{labels.formulaTotal(total)}</span>
                </>
              )}
            </span>
          </div>

          <Link
            href="/login"
            className={raisedClass('primary', 'shrink-0 gap-[9px] px-6 py-3.5 rounded-[4px] font-sans text-[15px] font-semibold')}
          >
            {labels.cta}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="w-full h-px bg-[#D8D3C9]" />

        <div className="flex flex-col sm:flex-row gap-6 sm:gap-0 items-start">
          {labels.features.map((feature) => (
            <div key={feature.title} className="flex-1 flex flex-col gap-[5px]">
              <span className="flex items-center gap-[7px]">
                <Check className="w-3.5 h-3.5 text-flame shrink-0" strokeWidth={3} />
                <span className="font-sans text-[14px] font-semibold text-ink">{feature.title}</span>
              </span>
              <span className="font-sans text-[13px] text-ink-muted">{feature.sub}</span>
            </div>
          ))}
        </div>
      </div>

      {/* The entire price list. Short enough to print in full, which is the
          claim — there is no footnote you have not been shown. */}
      <div className={raisedCardClass('w-full lg:w-[404px] shrink-0 flex flex-col gap-[18px] rounded-[4px] bg-paper pt-8 px-5 pb-[26px]')}>
        <span className={EYEBROW}>{labels.listEyebrow}</span>
        <div className="flex flex-col w-full">
          {PRICE_LIST_ROWS.map((n) => {
            const price = priceFor(n);
            const active = n === accounts;

            return (
              <div
                key={n}
                className={`flex items-center justify-between gap-4 px-3 py-[11px] rounded-[3px] border-b border-rule ${
                  active ? 'bg-flame-tint' : ''
                }`}
              >
                <span
                  className={`font-sans text-[14px] ${active ? 'font-semibold text-ink' : 'text-ink-soft'}`}
                >
                  {labels.listAccounts(n)}
                </span>
                <span
                  className={`font-mono text-[14px] font-semibold tabular-nums ${
                    active ? 'text-flame' : price === 0 ? 'text-[#8C857D]' : 'text-ink'
                  }`}
                >
                  {price === 0 ? labels.listFree : `$${price}`}
                </span>
              </div>
            );
          })}
          {/* The one row that is not a price. Past the ceiling an unattended
              card stops being the right way to buy, so the list ends in a
              person rather than a number. */}
          <Link
            href="/contact"
            className="group flex items-center justify-between gap-4 px-3 py-[11px] rounded-[3px] border-t border-rule hover:bg-band transition-colors"
          >
            <span className="font-sans text-[14px] text-ink-soft">{labels.listCeiling}</span>
            <span className="font-mono text-[14px] font-semibold text-ink group-hover:text-flame transition-colors">
              {labels.listCeilingValue}
            </span>
          </Link>
        </div>
        <p className="font-sans text-[13px] leading-[20px] text-ink-muted">{labels.listNote}</p>
      </div>
    </div>
  );
}
