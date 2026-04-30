'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight, Play } from 'lucide-react'

export function FinalCta() {
  const t = useTranslations('aiNative.finalCta')
  const headlineLines = t('headline').split('\n')

  return (
    <section className="bg-[#17151B] px-6 md:px-12 lg:px-[72px] py-28 md:py-36 flex flex-col items-center gap-9">
      {/* Eyebrow */}
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-px bg-[#FF6D1F]" />
        <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
          {t('eyebrow')}
        </span>
        <span className="w-7 h-px bg-[#FF6D1F]" />
      </div>

      {/* Headline */}
      <h2 className="font-playfair font-semibold text-[#FDFCF9] text-center text-[44px] sm:text-[64px] md:text-[80px] lg:text-[96px] leading-[1.02] tracking-[-0.025em] max-w-[1200px]">
        {headlineLines.map((line, i) => (
          <React.Fragment key={i}>
            {line}
            {i < headlineLines.length - 1 && <br />}
          </React.Fragment>
        ))}
      </h2>

      {/* Sub */}
      <p className="font-sans text-[#AAAAAA] text-center text-[15px] md:text-[17px] leading-[1.65] max-w-[640px]">
        {t('description')}
      </p>

      {/* CTAs */}
      <div className="flex flex-col sm:flex-row items-center gap-3.5 mt-3">
        <Link
          href="/connect"
          className="inline-flex items-center gap-2.5 px-8 py-[18px] bg-[#FF6D1F] text-[#1A1A1A] font-sans text-[15px] font-semibold hover:bg-[#FF6D1F]/90 transition-colors"
        >
          {t('ctaConnect')}
          <ArrowRight className="w-4 h-4" />
        </Link>
        <a
          href="#demo"
          className="inline-flex items-center gap-2.5 px-8 py-[18px] border border-[#3A3A3A] text-[#FDFCF9] font-sans text-[15px] font-semibold hover:bg-[#FDFCF9] hover:text-[#1A1A1A] transition-colors"
        >
          <Play className="w-3.5 h-3.5" />
          {t('ctaDemo')}
        </a>
      </div>
    </section>
  )
}
