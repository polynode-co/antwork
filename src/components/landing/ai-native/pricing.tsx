'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check } from 'lucide-react'
import { FREE_ACCOUNT_ALLOWANCE } from '@/lib/plan-limits'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'

/**
 * Landing pricing — one price, stated plainly.
 *
 *
 * The interactive calculator lives on /pricing. Here the job is to state the
 * number and get out of the way — a slider above the fold would be a toy. What
 * this section does share with /pricing is its register: IBM Plex for the
 * figures, mono for the labels and units, so arriving at the full page feels
 * like the same sentence continuing rather than a different pitch.
 */
const INCLUDED = ['platforms', 'posts', 'workspaces', 'tools'] as const

const EYEBROW = 'font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]'
const FIGURE = 'font-ibm-plex text-[56px] font-bold leading-none text-ink tabular-nums'

export function Pricing() {
  const t = useTranslations('aiNative.pricing')
  const headlineLines = t('headline').split('\n')

  return (
    <section id="pricing" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 border-t border-rule">
      <div className="flex flex-col items-center gap-5 mb-12 md:mb-16 text-center">
        <h2 className="font-ibm-plex font-bold text-ink text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] max-w-[820px]">
          {headlineLines.map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
            </React.Fragment>
          ))}
        </h2>
        <p className="font-sans text-ink-soft text-[15px] md:text-[17px] leading-[1.65] max-w-[620px]">
          {t('description')}
        </p>
      </div>

      <div className={raisedCardClass('flex flex-col gap-8 p-8 md:p-10 w-full max-w-[720px] mx-auto rounded-[4px] bg-paper')}>
        {/* The two halves of the price, side by side, because the free
            allowance is not a separate tier — it is the first part of the same
            sentence. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8">
          <div className="flex flex-col gap-2">
            <span className={EYEBROW}>{t('included.label')}</span>
            <div className="flex items-end gap-1.5">
              <span className={FIGURE}>{FREE_ACCOUNT_ALLOWANCE}</span>
              <span className="font-mono text-[13px] text-ink-muted mb-2">
                {t('included.unit')}
              </span>
            </div>
            <p className="font-sans text-[13.5px] text-ink-soft">{t('included.note')}</p>
          </div>

          <div className="flex flex-col gap-2 sm:border-l sm:border-rule-soft sm:pl-8">
            <span className={EYEBROW}>{t('extra.label')}</span>
            <div className="flex items-end gap-1.5">
              <span className={FIGURE}>${ACCOUNT_PRICE_USD}</span>
              <span className="font-mono text-[13px] text-ink-muted mb-2">{t('extra.unit')}</span>
            </div>
            <p className="font-sans text-[13.5px] text-ink-soft">{t('extra.note')}</p>
          </div>
        </div>

        <div className="h-px bg-rule-soft" />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
          {INCLUDED.map((item) => (
            <span key={item} className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-flame shrink-0 mt-0.5" strokeWidth={2.5} />
              <span className="font-sans text-[14px] text-ink">{t(`includes.${item}`)}</span>
            </span>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          <Link
            href="/login"
            className={raisedClass('primary', 'grow justify-center gap-2.5 w-full sm:w-auto px-7 py-3.5 rounded-[4px] font-sans text-[14px] font-semibold')}
          >
            {t('cta')}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/pricing"
            className={raisedClass('neutral', 'grow justify-center gap-2.5 w-full sm:w-auto px-7 py-3.5 rounded-[4px] font-sans text-[14px] font-semibold')}
          >
            {t('calculatorLink')}
          </Link>
        </div>
      </div>
    </section>
  )
}
