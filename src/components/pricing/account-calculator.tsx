'use client';

import React, { useState } from 'react';
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits';
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data';

/**
 * What your setup costs, as you drag.
 *
 * A slider normally means "choose your tier". This one does not: under
 * per-account pricing nobody picks a quantity up front — you connect accounts
 * and the bill follows. So it reads as a CALCULATOR, and the copy says "see
 * what your setup costs" rather than anything resembling a choice.
 *
 * The first two notches sit at $0 on purpose. Making the free allowance visible
 * on the same scale as the paid part is the whole argument: there is no tier
 * boundary to cross, just a price that starts at the third account.
 */
export function AccountCalculator({
  labels,
}: {
  labels: {
    legend: string;
    accounts: (n: number) => string;
    perMonth: string;
    included: string;
    billed: (n: number) => string;
    freeNote: string;
    average: (amount: string) => string;
  };
}) {
  const [accounts, setAccounts] = useState(FREE_ACCOUNT_ALLOWANCE + 1);
  const billed = Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE);
  const total = billed * ACCOUNT_PRICE_USD;
  const MAX = 12;
  // Across ALL connected accounts, not just the billed ones — that is the whole
  // point of showing it. The rate is flat, so the only thing this number can
  // express is the free allowance being amortised, and it should decay towards
  // the headline price rather than sit on it.
  const average = accounts > 0 ? total / accounts : 0;

  return (
    <div className="w-full max-w-[620px] flex flex-col gap-7">
      <div className="flex flex-col items-center gap-1">
        <span className="font-mono text-[10px] font-bold tracking-[0.18em] text-[#777777] uppercase">
          {labels.legend}
        </span>
        <div className="flex items-baseline gap-2">
          <span className="font-semibold text-[#1A1A1A] text-[56px] md:text-[68px] leading-none tracking-[-0.03em] tabular-nums">
            ${total}
          </span>
          <span className="font-sans text-[15px] text-[#555555]">{labels.perMonth}</span>
        </div>
        <span className="font-sans text-[13px] text-[#777777]">
          {billed === 0 ? labels.included : labels.billed(billed)}
        </span>
        {billed > 0 && (
          <span className="font-mono text-[11.5px] text-[#9A948C] tabular-nums">
            {labels.average(`$${average.toFixed(2)}`)}
          </span>
        )}
      </div>

      <div className="flex flex-col gap-3">
        <label htmlFor="account-count" className="sr-only">
          {labels.accounts(accounts)}
        </label>
        <input
          id="account-count"
          type="range"
          min={1}
          max={MAX}
          step={1}
          value={accounts}
          onChange={(event) => setAccounts(Number(event.target.value))}
          className="w-full accent-[#FF6D1F] cursor-pointer"
        />
        <div className="flex items-center justify-between">
          <span className="font-sans text-[13.5px] font-semibold text-[#1A1A1A]">
            {labels.accounts(accounts)}
          </span>
          <span className="font-mono text-[11px] text-[#777777]">
            {accounts === MAX ? `${MAX}+` : ''}
          </span>
        </div>
        {/* The free notches, called out rather than left to be inferred from a
            $0 readout the user may never see if they drag straight past. */}
        <p className="font-sans text-[12.5px] text-[#777777]">{labels.freeNote}</p>
      </div>
    </div>
  );
}
