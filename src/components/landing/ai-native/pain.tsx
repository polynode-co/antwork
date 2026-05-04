'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

export function Pain() {
  const t = useTranslations('aiNative.pain')
  const itemKeys = ['tabs', 'courier', 'replies'] as const
  const items = itemKeys.map((key, i) => ({
    n: String(i + 1).padStart(2, '0'),
    title: t(`items.${key}.title`),
    body: t(`items.${key}.body`),
  }))
  const headline1Lines = t('headline1').split('\n')

  return (
    <section className="px-6 md:px-12 lg:px-[72px] pt-24 md:pt-32 pb-24 md:pb-28 border-t border-[#E5E2DC]">
      {/* Heading */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10 lg:gap-16 mb-14 md:mb-16">
        <div className="flex flex-col gap-5 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#1A1A1A]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('eyebrow')}
            </span>
          </div>
          <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[40px] md:text-[56px] lg:text-[64px] leading-[1.05] tracking-[-0.02em]">
            {headline1Lines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headline1Lines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h2>
          <h2 className="font-playfair font-semibold text-[#FF6D1F] text-[40px] md:text-[56px] lg:text-[64px] leading-[1.05] tracking-[-0.02em]">
            {t('headline2')}
          </h2>
        </div>
        <p className="font-sans text-[#555555] text-[15px] leading-[1.65] max-w-[340px]">
          {t('description')}
        </p>
      </div>

      {/* 3-col grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 border-t border-[#E5E2DC]">
        {items.map((item, i) => (
          <div
            key={item.n}
            className={`flex flex-col gap-4 pt-9 ${
              i < items.length - 1 ? 'md:pr-9 md:border-r md:border-[#E5E2DC]' : ''
            } ${i > 0 ? 'md:pl-9 pt-9' : ''}`}
          >
            <span className="font-playfair font-semibold text-[40px] text-[#FF6D1F] leading-none">
              {item.n}
            </span>
            <h3 className="font-playfair font-bold text-[#1A1A1A] text-[22px] md:text-[24px] leading-[1.25]">
              {item.title}
            </h3>
            <p className="font-sans text-[#555555] text-[14px] leading-[1.65]">
              {item.body}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}
