'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { PlugZap, MessageSquare, Send } from 'lucide-react'

export function HowItWorks() {
  const t = useTranslations('aiNative.howItWorks')
  const stepKeys = ['connect', 'prompt', 'rest'] as const
  const icons = [PlugZap, MessageSquare, Send]
  const steps = stepKeys.map((key, i) => ({
    n: String(i + 1).padStart(2, '0'),
    title: t(`steps.${key}.title`),
    body: t(`steps.${key}.body`),
    chip: t(`steps.${key}.chip`),
    Icon: icons[i],
  }))
  const headlineLines = t('headline').split('\n')

  return (
    <section id="how-it-works" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
      {/* Heading */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10 lg:gap-16 mb-12 md:mb-16">
        <div className="flex flex-col gap-5 flex-1">
          <div className="flex items-center gap-2.5">
            <span className="w-7 h-px bg-[#1A1A1A]" />
            <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
              {t('eyebrow')}
            </span>
          </div>
          <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[36px] md:text-[48px] lg:text-[56px] leading-[1.1] tracking-[-0.015em]">
            {headlineLines.map((line, i) => (
              <React.Fragment key={i}>
                {line}
                {i < headlineLines.length - 1 && <br />}
              </React.Fragment>
            ))}
          </h2>
        </div>
        <p className="font-sans text-[#555555] text-[15px] leading-[1.65] max-w-[380px]">
          {t('description')}
        </p>
      </div>

      {/* 3-col grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 border-t border-[#E5E2DC]">
        {steps.map((s, i) => (
          <div
            key={s.n}
            className={`flex flex-col gap-4 pt-10 ${
              i < steps.length - 1 ? 'md:pr-9 md:border-r md:border-[#E5E2DC]' : ''
            } ${i > 0 ? 'md:pl-9' : ''}`}
          >
            <span className="font-playfair font-semibold text-[48px] text-[#FF6D1F] leading-none">
              {s.n}
            </span>
            <h3 className="font-playfair font-bold text-[#1A1A1A] text-[24px] md:text-[26px] leading-[1.2]">
              {s.title}
            </h3>
            <p className="font-sans text-[#555555] text-[14px] leading-[1.65]">{s.body}</p>
            <div className="self-start mt-2 inline-flex items-center gap-2 px-3 py-2 border border-[#E5E2DC]">
              <s.Icon className="w-3 h-3 text-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-semibold text-[#1A1A1A]">{s.chip}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
