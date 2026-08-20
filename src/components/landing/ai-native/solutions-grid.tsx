'use client'

// Who the product is for, on the landing page.
//
// The feature grid answers "what does it do"; this answers "is it for me",
// which is the question that actually decides whether someone keeps reading.
// Sits directly after the features so the two read as a pair, and carries the
// same raised-card treatment rather than inventing a second card style.
//
// id="use-cases" is deliberate: Google still surfaces antwork.io/#use-cases as
// a sitelink and the section that
// anchor pointed at was removed, so the link had nowhere to land. This gives it
// a real destination again.

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { ArrowRight, Building2, Briefcase, PenTool, type LucideIcon } from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'

const AUDIENCES: Array<{ key: string; slug: string; Icon: LucideIcon }> = [
  { key: 'agencies', slug: 'agencies', Icon: Building2 },
  { key: 'businesses', slug: 'businesses', Icon: Briefcase },
  { key: 'creators', slug: 'content-creators', Icon: PenTool },
]

export function SolutionsGrid() {
  const t = useTranslations('aiNative.solutionsGrid')

  return (
    <section
      id="use-cases"
      className="scroll-mt-24 px-6 md:px-12 lg:px-[72px] py-20 md:py-28 bg-[#FAF7F1] border-y border-[#E5E2DC]"
    >
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-12 md:gap-16">
        <div className="flex flex-col items-center gap-5">
          <h2 className="font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {t('title')}
          </h2>
          <p className="font-sans text-[#555555] text-center text-[15px] md:text-[17px] leading-[1.65] max-w-[620px]">
            {t('subtitle')}
          </p>
        </div>

        <div className="w-full grid grid-cols-1 md:grid-cols-3 gap-5 md:gap-6">
          {AUDIENCES.map(({ key, slug, Icon }) => (
            <Link
              key={key}
              href={`/solutions/${slug}` as never}
              className={raisedCardClass('group flex flex-col gap-4 p-7 md:p-8')}
            >
              <span className="inline-flex items-center justify-center w-11 h-11 bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A]">
                <Icon className="w-5 h-5 text-[#FF6D1F]" strokeWidth={2} />
              </span>
              <h3 className="text-[22px] font-semibold text-[#1A1A1A] tracking-[-0.01em]">
                {t(`items.${key}.title`)}
              </h3>
              <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                {t(`items.${key}.description`)}
              </p>
              <span
                className="mt-auto inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold pt-2"
                style={{ color: '#FF6D1F' }}
              >
                {t('learnMore')}
                <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}
