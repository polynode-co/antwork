'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  Rocket,
  Building2,
  Sparkles,
  MessagesSquare,
  Briefcase,
  ArrowRight,
} from 'lucide-react'

const PERSONAS = [
  { key: 'startups', slug: 'startups', Icon: Rocket },
  { key: 'creators', slug: 'content-creators', Icon: Sparkles },
  { key: 'community', slug: 'community-managers', Icon: MessagesSquare },
  { key: 'agencies', slug: 'agencies', Icon: Briefcase },
  { key: 'businesses', slug: 'businesses', Icon: Building2 },
] as const

export function UseCases() {
  const t = useTranslations('aiNative.useCases')
  const headlineLines = t('headline').split('\n')

  return (
    <section
      id="use-cases"
      className="px-6 md:px-12 lg:px-[72px] py-24 md:py-28 bg-[#FAF7F1] border-y border-[#E5E2DC]"
    >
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

      {/* Grid: 5 personas + 1 contact tile */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {PERSONAS.map(({ key, slug, Icon }) => {
          const prompt1 = t(`personas.${key}.prompts.0`)
          const prompt2 = t(`personas.${key}.prompts.1`)
          return (
            <Link
              key={key}
              href={`/solutions/${slug}` as never}
              className="group flex flex-col gap-5 p-7 md:p-8 bg-[#FDFCF9] border border-[#E5E2DC] hover:border-[#FF6D1F] transition-colors"
            >
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-11 h-11 bg-[#FFF7F2] border border-[#F7D6C1] group-hover:bg-[#FF6D1F] group-hover:border-[#FF6D1F] transition-colors">
                  <Icon className="w-5 h-5 text-[#FF6D1F] group-hover:text-[#FDFCF9] transition-colors" strokeWidth={1.75} />
                </div>
                <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#1A1A1A] uppercase">
                  {t(`personas.${key}.label`)}
                </span>
              </div>

              <h3 className="font-playfair font-semibold text-[#1A1A1A] text-[22px] md:text-[24px] leading-[1.2] tracking-[-0.012em]">
                {t(`personas.${key}.outcome`)}
              </h3>

              <div className="flex flex-col gap-2.5 mt-1">
                <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                  {t('whatYouAsk')}
                </span>
                <p className="font-mono text-[12px] leading-[1.55] text-[#1A1A1A] bg-[#FAF7F1] border border-[#E5E2DC] px-3 py-2.5">
                  &ldquo;{prompt1}&rdquo;
                </p>
                <p className="font-mono text-[12px] leading-[1.55] text-[#1A1A1A] bg-[#FAF7F1] border border-[#E5E2DC] px-3 py-2.5">
                  &ldquo;{prompt2}&rdquo;
                </p>
              </div>

              <span className="mt-auto inline-flex items-center gap-1.5 font-sans text-[12px] font-semibold text-[#FF6D1F] group-hover:gap-2.5 transition-all">
                {t('seeMore')}
                <ArrowRight className="w-3 h-3" />
              </span>
            </Link>
          )
        })}

        {/* Contact tile to round out the grid */}
        <Link
          href="/contact"
          className="group flex flex-col justify-between gap-5 p-7 md:p-8 bg-[#1A1A1A] border border-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] hover:border-[#FF6D1F] transition-colors"
        >
          <div className="flex flex-col gap-4">
            <span className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#FDFCF9]/70 group-hover:text-[#1A1A1A]/70 transition-colors">
              {t('contact.eyebrow')}
            </span>
            <h3 className="font-playfair font-semibold text-[26px] md:text-[28px] leading-[1.15] tracking-[-0.012em] text-[#FDFCF9] group-hover:text-[#1A1A1A] transition-colors">
              {t('contact.headline')}
            </h3>
            <p className="font-sans text-[13.5px] leading-[1.6] text-[#FDFCF9]/80 group-hover:text-[#1A1A1A]/80 transition-colors">
              {t('contact.description')}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-[#FF6D1F] group-hover:text-[#1A1A1A] group-hover:gap-2.5 transition-all">
            {t('contact.cta')}
            <ArrowRight className="w-3.5 h-3.5" />
          </span>
        </Link>
      </div>
    </section>
  )
}
