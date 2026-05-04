'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

export function Stats() {
  const t = useTranslations('aiNative.stats')
  const stats = [
    { value: '6h', body: t('saved') },
    { value: '3', body: t('tools') },
    { value: '94%', body: t('noTabs') },
  ]

  return (
    <section className="bg-[#FDFCF9] border-y border-[#E5E2DC] px-6 md:px-12 lg:px-[72px] py-16 md:py-20">
      <div className="grid grid-cols-1 md:grid-cols-3">
        {stats.map((s, i) => (
          <div
            key={s.value}
            className={`flex flex-col gap-2.5 ${
              i < stats.length - 1 ? 'md:pr-8 md:border-r md:border-[#E5E2DC]' : ''
            } ${i > 0 ? 'md:pl-8 mt-8 md:mt-0' : ''}`}
          >
            <span className="font-playfair font-semibold text-[56px] md:text-[64px] text-[#1A1A1A] tracking-[-0.025em] leading-none">
              {s.value}
            </span>
            <p className="font-sans text-[#555555] text-[13px] leading-[1.6]">{s.body}</p>
          </div>
        ))}
      </div>
    </section>
  )
}
