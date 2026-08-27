'use client';

import React, { useState } from 'react';
import { Minus, Plus, Check, ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

/** Slots drawn in the bar. Also the stepper's ceiling. */
const MAX_ACCOUNTS = 12;
/** Where the stepper opens — mid-range, so the bar reads as filled-and-fillable. */
const DEFAULT_ACCOUNTS = 7;
/** Reference rows. Values are derived, never written down twice. */
const PRICE_LIST_ROWS = [1, 2, 3, 5, 7, 10, 25];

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
  decrease: string;
  increase: string;
  features: { title: string; sub: string }[];
  listEyebrow: string;
  listAccounts: (n: number) => string;
  listFree: string;
  listNote: string;
}

/**
 * The calculator and the price list, side by side and sharing one count.
 *
 * They are a single component because the list is not a static table — the row
 * matching the stepper is highlighted, so dragging the count moves the
 * highlight. Split across two components that state would have to be lifted
 * into the page, which would force the whole page to be a client component for
 * no other reason.
 *
 * The bar is the argument the page is making: two slots that never cost
 * anything, then identical $5 slots. There is no tier boundary to explain
 * because there is no tier — which is easier to show in twelve boxes than to
 * write in a sentence.
 */
export function PricingCalculator({ labels }: { labels: PricingCalculatorLabels }) {
  const [accounts, setAccounts] = useState(DEFAULT_ACCOUNTS);
  const billed = Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE);
  const total = priceFor(accounts);

  const clamp = (n: number) => Math.min(MAX_ACCOUNTS, Math.max(1, n));

  return (
    <div className="w-full flex flex-col lg:flex-row items-stretch gap-6">
      {/* Calculator */}
      <div className="flex-1 flex flex-col gap-7 rounded-[14px] border border-[#E5E2DC] bg-[#FFF1E8] p-7 md:p-8">
        <div className="flex items-center justify-between gap-4">
          <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#8C857D] uppercase">
            {labels.calcLabel}
          </span>
          <div className="flex items-stretch rounded-[8px] border border-[#D8D3C9] overflow-hidden bg-white shrink-0">
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n - 1))}
              disabled={accounts <= 1}
              aria-label={labels.decrease}
              className="px-3 py-2 text-[#1A1A1A] disabled:text-[#C9C4BB] hover:bg-[#FAF7F1] disabled:hover:bg-white transition-colors"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
            <span className="px-4 py-2 font-mono text-[15px] font-semibold text-[#1A1A1A] tabular-nums border-x border-[#D8D3C9] min-w-[52px] text-center">
              {accounts}
            </span>
            <button
              type="button"
              onClick={() => setAccounts((n) => clamp(n + 1))}
              disabled={accounts >= MAX_ACCOUNTS}
              aria-label={labels.increase}
              className="px-3 py-2 bg-[#FF6D1F] text-white disabled:bg-[#F3D9C8] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        {/* One slot per account. Free slots stay outlined, paid slots fill. */}
        <div className="flex items-end gap-1.5">
          {Array.from({ length: MAX_ACCOUNTS }, (_, i) => {
            const slot = i + 1;
            const isFree = slot <= FREE_ACCOUNT_ALLOWANCE;
            const isPaid = !isFree && slot <= accounts;
            return (
              <div key={slot} className="flex-1 flex flex-col items-center gap-1.5">
                <div
                  className={`w-full h-9 rounded-[6px] border transition-colors ${
                    isFree
                      ? 'bg-white border-[#D8D3C9]'
                      : isPaid
                        ? 'bg-[#FF6D1F] border-[#FF6D1F]'
                        : 'bg-[#EAE7E0] border-[#EAE7E0]'
                  }`}
                />
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isFree
                      ? 'font-semibold text-[#1A1A1A]'
                      : isPaid
                        ? 'text-[#1A1A1A]'
                        : 'text-[#8C857D]'
                  }`}
                >
                  {isFree ? labels.free : isPaid ? `$${ACCOUNT_PRICE_USD}` : slot}
                </span>
              </div>
            );
          })}
        </div>

        <div className="w-full h-px bg-[#E5E2DC]" />

        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-6">
          <div className="flex flex-col gap-1.5">
            <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#8C857D] uppercase">
              {labels.priceEyebrow}
            </span>
            <span className="flex items-baseline gap-2">
              <span className="font-semibold text-[#1A1A1A] text-[56px] md:text-[64px] leading-none tracking-[-0.03em] tabular-nums">
                ${total}
              </span>
              <span className="font-sans text-[17px] text-[#555555]">{labels.perMonth}</span>
            </span>
            {/* The arithmetic, written out. It is the whole pricing model and it
                fits on one line, which is the point being made. */}
            <span className="flex items-center gap-1.5 flex-wrap font-sans text-[13px] pt-1">
              <span className="font-semibold text-[#1A1A1A]">{labels.formulaFree}</span>
              <span className="text-[#8C857D]">+</span>
              <span className="font-semibold text-[#FF6D1F]">{labels.formulaPaid(billed)}</span>
              <span className="text-[#8C857D]">=</span>
              <span className="font-semibold text-[#1A1A1A]">{labels.formulaTotal(total)}</span>
            </span>
          </div>

          <Link
            href="/login"
            className="inline-flex items-center justify-center gap-2.5 shrink-0 rounded-[8px] bg-[#FF6D1F] px-6 py-3.5 font-sans text-[15px] font-semibold text-white hover:bg-[#E85E12] transition-colors"
          >
            {labels.cta}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-6 gap-y-4">
          {labels.features.map((feature) => (
            <div key={feature.title} className="flex flex-col gap-0.5">
              <span className="flex items-center gap-2">
                <Check className="w-3.5 h-3.5 text-[#FF6D1F] shrink-0" strokeWidth={3} />
                <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
                  {feature.title}
                </span>
              </span>
              <span className="font-sans text-[13px] text-[#777777] pl-[22px]">{feature.sub}</span>
            </div>
          ))}
        </div>
      </div>

      {/* The entire price list. Short enough to print in full, which is the
          claim — there is no pricing page footnote you have not been shown. */}
      <div className="w-full lg:w-[380px] shrink-0 flex flex-col gap-5 rounded-[14px] border border-[#E5E2DC] bg-[#FDFCF9] p-7">
        <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-[#8C857D] uppercase">
          {labels.listEyebrow}
        </span>
        <div className="flex flex-col">
          {PRICE_LIST_ROWS.map((n) => {
            const price = priceFor(n);
            const active = n === accounts;
            return (
              <div
                key={n}
                className={`flex items-center justify-between gap-4 px-3 -mx-3 py-3 border-t border-[#EAE7E0] first:border-t-0 rounded-[6px] transition-colors ${
                  active ? 'bg-[#FFF1E8]' : ''
                }`}
              >
                <span
                  className={`font-sans text-[14px] ${
                    active ? 'font-semibold text-[#1A1A1A]' : 'text-[#555555]'
                  }`}
                >
                  {labels.listAccounts(n)}
                </span>
                <span
                  className={`font-sans text-[14px] font-semibold tabular-nums ${
                    price === 0
                      ? 'text-[#8C857D]'
                      : active
                        ? 'text-[#FF6D1F]'
                        : 'text-[#1A1A1A]'
                  }`}
                >
                  {price === 0 ? labels.listFree : `$${price}`}
                </span>
              </div>
            );
          })}
        </div>
        <p className="font-sans text-[13px] leading-[1.55] text-[#777777]">{labels.listNote}</p>
      </div>
    </div>
  );
}
