'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check } from 'lucide-react'
import { PLANS } from '@/components/pricing/plan-data'
import { raisedClass } from '@/components/ui/raised-button'

/**
 * Landing pricing section — a slim, static two-tier teaser (Free + Pro).
 * Prices come from the shared PLANS source of truth; feature copy is
 * localized. The full toggle / Stripe flow lives on /pricing, linked below.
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
      featureKeys: ['free.f1', 'free.f2'] as const,
    },
    {
      id: 'pro' as const,
      price: PLANS.pro.monthlyPrice,
      popular: true,
      href: '/pricing',
      featureKeys: ['pro.f1', 'pro.f2', 'pro.f3'] as const,
    },
  ]

  return (
    <section id="pricing" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 border-t border-[#E5E2DC]">
      {/* Heading */}
      <div className="flex flex-col items-center gap-5 mb-12 md:mb-16 text-center">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-px bg-[#FF6D1F]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
            {t('eyebrow')}
          </span>
          <span className="w-7 h-px bg-[#FF6D1F]" />
        </div>
        <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[36px] md:text-[48px] lg:text-[54px] leading-[1.05] tracking-[-0.02em]">
          {headlineLines.map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {i < headlineLines.length - 1 && <br className="hidden sm:block" />}
            </React.Fragment>
          ))}
        </h2>
        <p className="font-sans text-[#555555] text-[15px] md:text-[16px] leading-[1.6] max-w-[560px]">
          {t('description')}
        </p>
      </div>

      {/* Tiers */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-[820px] mx-auto">
        {tiers.map((tier) => (
          <div
            key={tier.id}
            className={`relative flex flex-col gap-6 p-8 bg-[#FDFCF9] border ${
              tier.popular ? 'border-[#1A1A1A] shadow-[0_3px_0_0_#525252]' : 'border-[#E5E2DC]'
            }`}
          >
            {tier.popular && (
              <span className="absolute -top-3 right-6 bg-[#FF6D1F] text-white font-sans text-[10px] font-bold tracking-[0.22em] px-3 py-1.5 border-[1.5px] border-[#1A1A1A]">
                {t('popular')}
              </span>
            )}
            <div className="flex flex-col gap-5">
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#777777]">
                {t(`${tier.id}.name`).toUpperCase()}
              </span>
              <div className="flex items-end gap-1.5">
                <span className="font-playfair text-[56px] font-semibold leading-none tracking-[-0.04em] text-[#1A1A1A]">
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
