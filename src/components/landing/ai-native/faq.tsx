'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'

type FaqItem = { question: string; answer: string }

export function Faq() {
  const t = useTranslations('aiNative.faq')
  const items = t.raw('items') as FaqItem[]

  return (
    <section
      id="faq"
      className="scroll-mt-24 px-6 md:px-12 lg:px-[72px] py-24 md:py-28 border-t border-[#E5E2DC]"
    >
      <div className="max-w-3xl mx-auto flex flex-col gap-10 md:gap-12">
        <h2 className="font-semibold text-[#1A1A1A] text-center text-[36px] md:text-[48px] lg:text-[54px] leading-[1.05] tracking-[-0.02em]">
          {t('headline')}
        </h2>

        <div className="flex flex-col border-t border-[#E5E2DC]">
          {items.map((f, i) => (
            <details key={i} className="group border-b border-[#E5E2DC]">
              <summary className="flex items-start justify-between gap-4 py-5 cursor-pointer list-none">
                <span className="font-sans text-[17px] md:text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                  {f.question}
                </span>
                <span
                  aria-hidden="true"
                  className="shrink-0 mt-1 font-sans text-[20px] leading-none text-[#FF6D1F] transition-transform group-open:rotate-45"
                >
                  +
                </span>
              </summary>
              <p className="font-sans text-[15px] text-[#555555] leading-[1.65] pb-5 max-w-[62ch]">
                {f.answer}
              </p>
            </details>
          ))}
        </div>

        {/* Closing CTA — keeps the conversion point the old final-CTA section carried */}
        <div className="flex flex-col items-center gap-4 pt-2">
          <p className="font-sans text-[15px] text-[#555555] text-center">{t('ctaText')}</p>
          <Link
            href="/connect"
            className={raisedClass(
              'primary',
              'gap-2.5 px-8 py-[16px] font-sans text-[15px] font-semibold'
            )}
          >
            {t('cta')}
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>
    </section>
  )
}
