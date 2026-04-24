'use client'

import React from 'react'
import { useTranslations } from 'next-intl'

export function Testimonials() {
  const t = useTranslations('aiNative.testimonials')
  const quotes = [
    {
      key: 'mira',
      body: t('items.mira.body'),
      name: 'Mira Ahmadi',
      meta: t('items.mira.meta'),
      dark: true,
      avatar: '#CC785C',
    },
    {
      key: 'dev',
      body: t('items.dev.body'),
      name: 'Dev Patel',
      meta: t('items.dev.meta'),
      dark: false,
      avatar: '#3A2419',
    },
  ]
  const headlineLines = t('headline').split('\n')

  return (
    <section className="bg-[#F7F4EE] px-6 md:px-12 lg:px-[72px] py-24 md:py-28">
      {/* Heading */}
      <div className="flex flex-col gap-5 mb-12 md:mb-14">
        <div className="flex items-center gap-2.5">
          <span className="w-7 h-px bg-[#1A1A1A]" />
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
            {t('eyebrow')}
          </span>
        </div>
        <h2 className="font-playfair font-semibold text-[#1A1A1A] text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em]">
          {headlineLines.map((line, i) => (
            <React.Fragment key={i}>
              {line}
              {i < headlineLines.length - 1 && <br />}
            </React.Fragment>
          ))}
        </h2>
      </div>

      {/* 2-col */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {quotes.map((q) => (
          <div
            key={q.key}
            className={`flex flex-col gap-8 p-10 ${
              q.dark ? 'bg-[#17151B]' : 'bg-[#FDFCF9] border border-[#E5E2DC]'
            }`}
          >
            <span
              className="font-playfair italic text-[80px] leading-[0.6] text-[#FF6D1F]"
              aria-hidden
            >
              &ldquo;
            </span>
            <p
              className={`font-playfair italic text-[20px] md:text-[22px] leading-[1.45] ${
                q.dark ? 'text-[#FDFCF9]' : 'text-[#1A1A1A]'
              }`}
            >
              {q.body}
            </p>
            <div className="flex items-center gap-3.5 mt-2">
              <span className="w-11 h-11 rounded-full" style={{ background: q.avatar }} />
              <div className="flex flex-col gap-1">
                <span className={`font-sans text-[14px] font-semibold ${q.dark ? 'text-[#FDFCF9]' : 'text-[#1A1A1A]'}`}>
                  {q.name}
                </span>
                <span className={`font-sans text-[12px] ${q.dark ? 'text-[#AAAAAA]' : 'text-[#777777]'}`}>
                  {q.meta}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
