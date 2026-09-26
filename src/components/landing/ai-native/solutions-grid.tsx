'use client'

// Who the product is for, on the landing page.
//
// The feature grid answers "what does it do"; this answers "is it for me",
// which is the question that actually decides whether someone keeps reading.
//
// Columns rather than cards. Three raised cards read as three products to
// choose between; this is one audience split three ways, and a reader is meant
// to find themselves in it and move on. The rules between columns do the
// separating that the card borders were doing, without implying the columns are
// alternatives.
//
// Each column opens with a hand-drawn sketch of that reader rather than an
// 01/02/03: the numbers implied an order the audiences don't have, and a
// picture of "someone like me" does the recognising faster than a label. The
// artwork is generated on the antwork.pen canvas ("Who it is for — hand-drawn
// illustrations") and exported to public/landing/who/.
//
// id="use-cases" is deliberate: Google still surfaces antwork.io/#use-cases as
// a sitelink and the section that
// anchor pointed at was removed, so the link had nowhere to land. This gives it
// a real destination again.

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { ArrowRight } from 'lucide-react'

const AUDIENCES = [
  { key: 'agencies', slug: 'agencies', art: '/landing/who/agencies.svg' },
  { key: 'businesses', slug: 'businesses', art: '/landing/who/businesses.svg' },
  { key: 'creators', slug: 'content-creators', art: '/landing/who/creators.svg' },
] as const

export function SolutionsGrid() {
  const t = useTranslations('aiNative.solutionsGrid')

  return (
    <section
      id="use-cases"
      // Gutter matches the sections above and below rather than the 120px the
      // canvas frame uses; the inner max-width carries the design's measure.
      className="scroll-mt-24 px-[18px] md:px-10 py-20 md:py-24 bg-band border-y border-rule"
    >
      <div className="mx-auto w-full max-w-[1280px]">
      <div className="max-w-[1200px] mx-auto flex flex-col gap-10 md:gap-14">
        {/* Headline left, standfirst right, aligned on their baselines — the
            two halves of one sentence rather than a stacked centred block. */}
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6 lg:gap-16">
          <div className="flex flex-col gap-4 max-w-[660px]">
            <span className="font-mono text-[11px] font-semibold tracking-[1.4px] uppercase text-[#8C857D]">
              {t('eyebrow')}
            </span>
            <h2 className="font-ibm-plex font-bold text-ink text-[32px] md:text-[40px] lg:text-[44px] leading-[1.09]">
              {t('title')}
            </h2>
          </div>
          <p className="font-sans text-[15px] leading-[25px] text-ink-soft lg:w-[380px] lg:shrink-0">
            {t('subtitle')}
          </p>
        </div>

        <div className="flex flex-col md:flex-row md:items-stretch">
          {AUDIENCES.map(({ key, slug, art }, i) => (
            <React.Fragment key={key}>
              {i > 0 && (
                <div
                  aria-hidden
                  className="hidden md:block w-px shrink-0 self-stretch bg-[#D8D3C9]"
                />
              )}
              {/* The whole column is the link. The canvas only marks "Learn
                  more", but a three-line column with one 13px target is a
                  needlessly small thing to hit. */}
              <Link
                href={`/solutions/${slug}` as never}
                className={`group flex-1 flex flex-col gap-[18px] py-8 md:py-0 border-t border-rule md:border-t-0 first:border-t-0 first:pt-0 ${
                  i === 0 ? 'md:pr-11' : i === AUDIENCES.length - 1 ? 'md:pl-11' : 'md:px-11'
                }`}
              >
                {/* Decorative: the heading below names the audience. */}
                <Image
                  src={art}
                  alt=""
                  aria-hidden
                  width={128}
                  height={128}
                  className="h-[88px] w-[88px] md:h-[128px] md:w-[128px] -ml-1"
                />
                <h3 className="font-ibm-plex font-bold text-ink text-[21px] leading-[26px]">
                  {t(`items.${key}.title`)}
                </h3>
                <p className="font-sans text-[15px] leading-[25px] text-ink-soft">
                  {t(`items.${key}.description`)}
                </p>
                <span className="mt-auto inline-flex items-center gap-[7px] pt-1 font-sans text-[13px] font-semibold text-flame">
                  {t('learnMore')}
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </span>
              </Link>
            </React.Fragment>
          ))}
        </div>
      </div>
      </div>
    </section>
  )
}
