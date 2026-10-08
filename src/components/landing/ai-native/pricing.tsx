'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import {
  PricingCalculator,
  usePricingCalculatorLabels,
} from '@/components/pricing/pricing-calculator'

/**
 * Landing pricing — the same calculator /pricing runs.
 *
 * This used to be two tier cards (Free and Pro), then a card stating the two
 * halves of the price in its own markup. Both drifted from /pricing, because a
 * second rendering of the same rule is a second thing to keep true: the tier
 * cards outlived the tiers, and the two-figure card was still promising an
 * upgrade "when you outgrow the free tier" months after the tiers were gone.
 *
 * Rendering the real component removes that class of bug rather than fixing an
 * instance of it. The bar, the arithmetic and the price list are the argument,
 * and someone who works it out here arrives at /pricing already knowing it.
 */
export function Pricing() {
  const t = useTranslations('aiNative.pricing')
  const labels = usePricingCalculatorLabels()
  const headlineLines = t('headline').split('\n')

  return (
    <section id="pricing" className="px-[18px] md:px-10 py-24 md:py-28 border-t border-rule">
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="flex flex-col items-center gap-5 mb-12 md:mb-14 text-center">
        <h2 className="font-ibm-plex font-bold text-ink text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] max-w-[820px]">
          {headlineLines.map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {/* The space is what a phone sees: there the break is hidden, and
                  without it the lines ran together as "free.Then". */}
              {i < headlineLines.length - 1 && (
                <>
                  {' '}
                  <br className="hidden sm:block" />
                </>
              )}
            </React.Fragment>
          ))}
        </h2>
        <p className="font-sans text-ink-soft text-[15px] md:text-[17px] leading-[1.65] max-w-[620px]">
          {t('description')}
        </p>
      </div>

      <div className="max-w-[1280px] mx-auto">
        <PricingCalculator labels={labels} />
      </div>

      {/* The calculator carries its own CTA, so this is the other question a
          pricing section has to answer: where the rest of the detail lives. */}
      <div className="flex justify-center mt-10">
        <Link
          href="/pricing"
          className="inline-flex items-center gap-2 font-sans text-[14px] font-semibold text-ink hover:text-flame transition-colors"
        >
          {t('fullLink')}
          <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
      </div>
    </section>
  )
}
