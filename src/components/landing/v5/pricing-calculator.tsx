'use client'

import React, { useState } from 'react'
import { Check, Infinity as InfinityIcon, Minus, Plus, Sparkles, Undo2, UserRound } from 'lucide-react'
import { StartLink } from '@/components/marketing/start-link'
import { priceFor, usePricingCalculatorLabels } from '@/components/pricing/pricing-calculator'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { FREE_ACCOUNT_ALLOWANCE, SELF_SERVE_ACCOUNT_CEILING } from '@/lib/plan-limits'
import { cn } from '@/lib/utils'

const SLOTS_WIDE = 10
const SLOTS_NARROW = 6
const FEATURE_ICONS = [InfinityIcon, Sparkles, Undo2]
const EYEBROW = 'font-mono text-[10.5px] font-medium uppercase tracking-[0.14em]'

/**
 * The landing's pricing: the calculator /pricing runs, in the landing's
 * language (antwork.pen "PRICING (live) — the calculator in today's design").
 *
 * Same rule, same arithmetic (`priceFor`) and the same labels as
 * `PricingCalculator`, so the two cannot disagree on a number or a word; only
 * the drawing differs. Flat and ruled, the free slots in flame, the price on
 * the dark panel the hero prompt uses. It opens on the free allowance, so the
 * first price anyone sees is $0.
 */
export function LandingPricingCalculator() {
  const labels = usePricingCalculatorLabels()
  const [accounts, setAccounts] = useState(FREE_ACCOUNT_ALLOWANCE)
  // What is being typed, when it differs from the committed number, so the
  // field can be cleared mid-edit.
  const [draft, setDraft] = useState<string | null>(null)
  const billed = Math.max(0, accounts - FREE_ACCOUNT_ALLOWANCE)
  const total = priceFor(accounts)
  const isFree = total === 0
  const clamp = (n: number) => Math.min(SELF_SERVE_ACCOUNT_CEILING, Math.max(1, n))
  // `ph-no-rageclick`: tapping a stepper fast is how you get from 2 to 7.
  const step = 'ph-no-rageclick flex h-12 w-12 shrink-0 items-center justify-center transition-colors disabled:pointer-events-none disabled:opacity-40'

  return (
    <div className="grid border border-rule bg-white lg:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex flex-col gap-6 px-5 py-7 text-left sm:px-10 sm:py-9">
        <div className="flex flex-col gap-2">
          <h3 className="font-ibm-plex text-[24px] font-light leading-[1.15] tracking-[-0.01em] text-ink md:text-[28px]">
            {labels.calcLabel}
          </h3>
          <p className="text-[14px] leading-[1.5] text-ink-soft">{labels.hint}</p>
        </div>

        <div className="flex items-center gap-7">
          <button
            type="button"
            onClick={() => setAccounts((n) => clamp(n - 1))}
            disabled={accounts <= 1}
            aria-label={labels.decrease}
            className={cn(step, 'border border-ink text-ink hover:bg-band')}
          >
            <Minus className="h-[18px] w-[18px]" aria-hidden />
          </button>
          <label className="flex w-[84px] flex-col items-center">
            {/* `!` because globals.css forces inputs to 16px below `sm` (iOS zoom). */}
            <input
              type="text"
              inputMode="numeric"
              value={draft ?? String(accounts)}
              aria-label={labels.calcLabel}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '')
                setDraft(digits)
                if (digits) setAccounts(clamp(parseInt(digits, 10)))
              }}
              onBlur={() => setDraft(null)}
              className="w-full bg-transparent text-center font-ibm-plex !text-[52px] font-light leading-none tracking-[-0.03em] text-ink tabular-nums outline-none focus:bg-band"
            />
            <span className="font-mono text-[11px] tracking-[0.06em] text-ink-soft">{labels.unit(accounts)}</span>
          </label>
          <button
            type="button"
            onClick={() => setAccounts((n) => clamp(n + 1))}
            disabled={accounts >= SELF_SERVE_ACCOUNT_CEILING}
            aria-label={labels.increase}
            className={cn(step, 'bg-flame text-white hover:bg-[#E85F14]')}
          >
            <Plus className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>

        <div className="flex h-[64px] border border-rule sm:h-[72px]" aria-hidden>
          {Array.from({ length: SLOTS_WIDE }, (_, i) => {
            const slot = i + 1
            const free = slot <= FREE_ACCOUNT_ALLOWANCE
            const paid = !free && slot <= accounts
            return (
              <div
                key={slot}
                className={cn(
                  'min-w-0 flex-1 flex-col items-center justify-center gap-1.5 border-r border-rule transition-colors last:border-r-0',
                  slot > SLOTS_NARROW ? 'hidden sm:flex' : 'flex',
                  slot === SLOTS_NARROW && 'border-r-0 sm:border-r',
                  free && 'bg-[#FFF4EC] text-[#C2410C] shadow-[inset_0_2px_0_#FF6D1F]',
                  paid && 'bg-[#1C1B19] text-white',
                  !free && !paid && 'text-[#D8D3C9]'
                )}
              >
                {free || paid ? (
                  <>
                    <UserRound className="h-4 w-4" strokeWidth={2} />
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em]">
                      {free ? labels.free : `$${ACCOUNT_PRICE_USD}`}
                    </span>
                  </>
                ) : (
                  <Plus className="h-3.5 w-3.5" />
                )}
              </div>
            )
          })}
        </div>
        {accounts > SLOTS_NARROW && (
          <span className={cn('-mt-3 self-end font-mono text-[12px] font-semibold text-ink', accounts <= SLOTS_WIDE && 'sm:hidden')}>
            <span className="sm:hidden">{labels.more(accounts - SLOTS_NARROW)}</span>
            {accounts > SLOTS_WIDE && <span className="hidden sm:inline">{labels.more(accounts - SLOTS_WIDE)}</span>}
          </span>
        )}

        <ul className="mt-auto hidden grid-cols-3 gap-6 border-t border-rule pt-5 lg:grid">
          {labels.features.map((feature, i) => {
            const Icon = FEATURE_ICONS[i]
            return (
              <li key={feature.title} className="flex min-w-0 gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-[#FFF4EC]">
                  <Icon className="h-4 w-4 text-flame" aria-hidden />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[13.5px] font-semibold text-ink">{feature.title}</span>
                  <span className="text-[12.5px] leading-[1.45] text-ink-soft">{feature.sub}</span>
                </span>
              </li>
            )
          })}
        </ul>
      </div>

      <div className="flex flex-col justify-center gap-3 border-t-[3px] border-flame bg-[#1C1B19] px-5 py-7 text-left sm:px-9 sm:py-10">
        <span className={cn(EYEBROW, 'text-[#8C857D]')}>[{labels.priceEyebrow}]</span>
        <span className="flex items-end gap-2">
          <span
            className={cn(
              'font-ibm-plex text-[56px] font-light leading-none tracking-[-0.035em] tabular-nums lg:text-[72px]',
              isFree ? 'text-[#FF8A4C]' : 'text-white'
            )}
          >
            ${total}
          </span>
          <span className="pb-1.5 font-mono text-[12px] text-[#B8B2AA]">{labels.perMonth}</span>
        </span>
        {isFree ? (
          <p className="text-[14px] leading-[1.45] text-[#EDEAE4]">{labels.freeNote(accounts)}</p>
        ) : (
          <dl className="flex w-full flex-col text-[13.5px]">
            <div className="flex justify-between border-b border-[#3A3935] py-2">
              <dt className="text-[#B8B2AA]">{labels.listAccounts(FREE_ACCOUNT_ALLOWANCE)}</dt>
              <dd className="font-semibold text-[#FF8A4C]">{labels.listFree}</dd>
            </div>
            <div className="flex justify-between border-b border-[#3A3935] py-2">
              <dt className="text-[#B8B2AA]">{labels.formulaPaid(billed)}</dt>
              <dd className="font-semibold text-white tabular-nums">${total}</dd>
            </div>
            <div className="flex justify-between py-2 font-semibold text-white">
              <dt>{labels.total}</dt>
              <dd className="tabular-nums">{labels.formulaTotal(total)}</dd>
            </div>
          </dl>
        )}
        <StartLink
          label={labels.cta}
          className="mt-2 inline-flex w-full items-center justify-center gap-2 bg-flame px-5 py-[14px] text-[15px] font-semibold text-[#1C1B19] transition-colors hover:bg-[#FF8A4C]"
        />
        <span className="text-center font-mono text-[11px] text-[#8C857D]">{labels.reassure}</span>

        <ul className="flex flex-col gap-2 border-t border-[#3A3935] pt-4 lg:hidden">
          {labels.features.map((feature) => (
            <li key={feature.title} className="flex items-start gap-2 text-[13px] text-[#EDEAE4]">
              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-flame" strokeWidth={3} aria-hidden />
              <span>
                <span className="font-semibold text-white">{feature.title}</span> {feature.sub}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
