'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

export function AhaMoment() {
  const t = useTranslations('aiNative.ahaMoment')
  const headlineLines = t('headline').split('\n')

  return (
    <section className="bg-[#17151B] px-6 md:px-12 lg:px-[72px] py-28 md:py-36 lg:py-40 flex flex-col items-center gap-9">
      {/* Eyebrow */}
      <div className="flex items-center gap-2.5">
        <span className="w-7 h-px bg-[#FF6D1F]" />
        <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F]">
          {t('eyebrow')}
        </span>
        <span className="w-7 h-px bg-[#FF6D1F]" />
      </div>

      {/* Headline */}
      <h2 className="font-playfair font-semibold text-[#FDFCF9] text-center text-[40px] sm:text-[56px] md:text-[72px] lg:text-[84px] leading-[1.05] tracking-[-0.02em] max-w-[1200px]">
        {headlineLines.map((line, i) => (
          <React.Fragment key={i}>
            {line}
            {i < headlineLines.length - 1 && <br />}
          </React.Fragment>
        ))}
      </h2>

      {/* Sub */}
      <p className="font-sans italic text-[#AAAAAA] text-[15px] md:text-[17px] text-center max-w-[700px] leading-[1.6]">
        {t('subhead')}
      </p>

      {/* Vertical line */}
      <span className="w-px h-12 bg-[#FF6D1F] mt-4" />
    </section>
  )
}
