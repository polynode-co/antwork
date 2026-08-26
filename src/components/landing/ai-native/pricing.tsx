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
 * number and get out of the way — a slider above the fold would be a toy.
 */
const INCLUDED = ['platforms', 'posts', 'workspaces', 'tools'] as const

export function Pricing() {
  const t = useTranslations('aiNative.pricing')
  const headlineLines = t('headline').split('\n')

  return (
    <section id="pricing" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 border-t border-[#E5E2DC]">
      <div className="flex flex-col items-center gap-5 mb-12 md:mb-16 text-center">
        <h2 className="font-semibold text-[#1A1A1A] text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
          {headlineLines.map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
            </React.Fragment>
          ))}
        </h2>
        <p className="font-sans text-[#555555] text-[15px] md:text-[17px] leading-[1.65] max-w-[620px]">
          {t('description')}
        </p>
      </div>

      <div className={raisedCardClass('flex flex-col gap-8 p-8 md:p-10 w-full max-w-[720px] mx-auto')}>
        {/* The two halves of the price, side by side, because the free
            allowance is not a separate tier — it is the first part of the same
            sentence. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8">
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-3">
              <span className="w-4 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
                {t('included.label')}
              </span>
            </span>
            <div className="flex items-end gap-1.5">
              <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                {FREE_ACCOUNT_ALLOWANCE}
              </span>
              <span className="font-sans text-[13px] text-[#777777] mb-2">
                {t('included.unit')}
              </span>
            </div>
            <p className="font-sans text-[13.5px] text-[#555555]">{t('included.note')}</p>
          </div>

          <div className="flex flex-col gap-2 sm:border-l sm:border-[#EAE7E0] sm:pl-8">
            <span className="flex items-center gap-3">
              <span className="w-4 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
                {t('extra.label')}
              </span>
            </span>
            <div className="flex items-end gap-1.5">
              <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                ${ACCOUNT_PRICE_USD}
              </span>
              <span className="font-sans text-[13px] text-[#777777] mb-2">{t('extra.unit')}</span>
            </div>
            <p className="font-sans text-[13.5px] text-[#555555]">{t('extra.note')}</p>
          </div>
        </div>

        <div className="h-px bg-[#EAE7E0]" />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-3">
          {INCLUDED.map((item) => (
            <span key={item} className="flex items-start gap-2.5">
              <Check className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2.5} />
              <span className="font-sans text-[14px] text-[#1A1A1A]">
                {t(`includes.${item}`)}
              </span>
            </span>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row items-center gap-3">
          <Link
            href="/login"
            className={raisedClass('primary', 'grow justify-center gap-2.5 w-full sm:w-auto px-7 py-3.5 font-sans text-[14px] font-semibold')}
          >
            {t('cta')}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/pricing"
            className={raisedClass('neutral', 'grow justify-center gap-2.5 w-full sm:w-auto px-7 py-3.5 font-sans text-[14px] font-semibold')}
          >
            {t('calculatorLink')}
          </Link>
        </div>
      </div>
    </section>
  )
}
