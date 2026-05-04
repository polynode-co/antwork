'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

export function PromptExamples() {
  const t = useTranslations('aiNative.promptExamples')
  const promptKeys = ['publish', 'schedule', 'reply', 'analyze', 'repurpose', 'plan'] as const
  const prompts = promptKeys.map((key) => ({
    label: t(`prompts.${key}.label`),
    text: `"${t(`prompts.${key}.text`)}"`,
  }))
  const headlineLines = t('headline').split('\n')

  return (
    <section id="examples" className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
      {/* Heading */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-10 lg:gap-16 mb-12 md:mb-14">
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

      {/* 2x3 grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {prompts.map((p) => (
          <div
            key={p.label}
            className="flex flex-col gap-4 p-7 bg-[#FAF7F1] border border-[#E5E2DC]"
          >
            <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F]">
              {p.label}
            </span>
            <p className="font-playfair italic text-[#1A1A1A] text-[20px] md:text-[22px] leading-[1.45]">
              {p.text}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}
