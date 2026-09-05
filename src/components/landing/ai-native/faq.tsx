'use client'

import React from 'react'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { raisedClass } from '@/components/ui/raised-button'
import { FaqSection, type FaqEntry } from '@/components/marketing/faq-section'

export function Faq() {
  const t = useTranslations('aiNative.faq')
  const items = t.raw('items') as FaqEntry[]

  return (
    <section
      id="faq"
      className="scroll-mt-24 px-[18px] md:px-10 py-24 md:py-28 border-t border-rule"
    >
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="max-w-[1200px] mx-auto flex flex-col gap-12 md:gap-14">
        {/* No header link here: this block already closes with the primary CTA
            below, and two competing invitations in one section split the click. */}
        <FaqSection title={t('headline')} items={items} link={null} />

        {/* Closing CTA — keeps the conversion point the old final-CTA section carried */}
        <div className="flex flex-col items-center gap-4">
          <p className="font-sans text-[15px] text-ink-soft text-center">{t('ctaText')}</p>
          <Link
            href="/login"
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
      </div>
    </section>
  )
}
