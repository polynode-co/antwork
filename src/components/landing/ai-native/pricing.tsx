'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check } from 'lucide-react'
import { PLANS } from '@/components/pricing/plan-data'
import { raisedClass, raisedCardClass } from '@/components/ui/raised-button'

/**
 * Landing pricing section — a slim, static two-tier teaser (Free + Pro).
 * Prices come from the shared PLANS source of truth; feature copy is
 * localized. The full toggle / Stripe flow lives on /pricing, linked below.
 *
 * Cards carry `raisedCardClass` like every other card on the site. They used to
 * hand-roll the border and shadow, which left the free tier flat and the pro
 * tier raised but static — the one place on the landing where a card did not
 * lift. The "popular" marker is the badge, not a different card treatment.
 */
export function Pricing() {
  const t = useTranslations('aiNative.pricing')
  const headlineLines = t('headline').split('\n')

  const tiers = [
    {
      id: 'free' as const,
      price: PLANS.free.monthlyPrice,
      popular: false,
      href: '/connect',
      featureKeys: ['free.f1', 'free.f2', 'free.f3'] as const,
    },
    {
      id: 'pro' as const,
      price: PLANS.pro.monthlyPrice,
      popular: true,
      href: '/pricing',
      featureKeys: ['pro.f1', 'pro.f2', 'pro.f3', 'pro.f4'] as const,
    },
  ]

  return (
    <section id="pricing" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 border-t border-[#E5E2DC]">
      {/* Heading — same scale as the feature and audience grids above. */}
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

      {/* Tiers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6 w-full max-w-[820px] mx-auto">
        {tiers.map((tier) => (
          <div key={tier.id} className={raisedCardClass('relative flex flex-col gap-6 p-7 md:p-8')}>
            {tier.popular && (
              <span className="absolute -top-3 right-6 bg-[#FF6D1F] text-white font-sans text-[10px] font-bold tracking-[0.22em] px-3 py-1.5 border-[1.5px] border-[#1A1A1A]">
                {t('popular')}
              </span>
            )}
            <div className="flex flex-col gap-5">
              {/* Same in-card label device as StepList's "STEP 01". */}
              <span className="flex items-center gap-3">
                <span className="w-4 h-px bg-[#FF6D1F]" />
                <span className="font-sans text-[11px] font-bold tracking-[0.25em] uppercase text-[#FF6D1F]">
                  {t(`${tier.id}.name`)}
                </span>
              </span>
              <div className="flex items-end gap-1.5">
                <span className="text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
                  ${tier.price}
                </span>
                <span className="font-sans text-[13px] text-[#777777] mb-1.5">
                  {t('perMonth')}
                </span>
              </div>
              <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                {t(`${tier.id}.desc`)}
              </p>
              <Link
                href={tier.href}
                className={raisedClass(
                  tier.popular ? 'primary' : 'neutral',
                  'justify-center gap-2.5 w-full py-3.5 font-sans text-[14px] font-semibold'
                )}
              >
                {t(`${tier.id}.cta`)}
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="h-px bg-[#E5E2DC]" />
            <ul className="flex flex-col gap-2.5">
              {tier.featureKeys.map((key) => (
                <li key={key} className="flex items-start gap-2.5">
                  <Check className="w-4 h-4 text-[#FF6D1F] shrink-0 mt-0.5" strokeWidth={2.5} />
                  <span className="font-sans text-[13.5px] text-[#1A1A1A]">{t(key)}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Full-pricing link */}
      <div className="flex justify-center mt-10">
        <Link
          href="/pricing"
          className="group inline-flex items-center gap-2 font-sans text-[14px] font-semibold text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
        >
          {t('fullLink')}
          <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </section>
  )
}
