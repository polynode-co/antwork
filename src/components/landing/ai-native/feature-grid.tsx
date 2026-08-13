'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  ArrowRight,
  LayoutGrid,
  Fingerprint,
  Brain,
  TrendingUp,
  CalendarClock,
  BarChart3,
  type LucideIcon,
} from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'

// Every card now points at a page that exists. `memory` and `dataDriven` were
// capability descriptions with nothing to click through to — replaced by the
// two features that had real tool surface and no card.
const FEATURES: Array<{ key: string; slug: string; Icon: LucideIcon }> = [
  { key: 'mcpApps', slug: 'mcp-apps', Icon: LayoutGrid },
  { key: 'voiceProfiles', slug: 'voice-profiles', Icon: Fingerprint },
  { key: 'aiContent', slug: 'ai-content', Icon: Brain },
  { key: 'scheduling', slug: 'scheduling', Icon: CalendarClock },
  { key: 'analytics', slug: 'analytics', Icon: BarChart3 },
  { key: 'workspaces', slug: 'workspaces', Icon: TrendingUp },
]

export function FeatureGrid() {
  const t = useTranslations('aiNative.featureGrid')

  return (
    <section id="features" className="scroll-mt-24 px-6 md:px-12 lg:px-[72px] py-20 md:py-28 bg-[#FDFCF9]">
      <div className="max-w-[1100px] mx-auto flex flex-col items-center gap-12 md:gap-16">
        {/* Title */}
        <div className="flex flex-col items-center gap-5">
          <h2 className="font-semibold text-[#1A1A1A] text-center text-[32px] md:text-[44px] lg:text-[52px] leading-[1.1] tracking-[-0.015em] max-w-[820px]">
            {t('title')}
          </h2>
        </div>

        {/* Separated cards carrying the hero's raised treatment, motion
            included — see `raisedCardClass` in ui/raised-button. Gapped rather
            than sharing hairlines, so each feature reads as its own object
            instead of a table cell (and so each can lift independently). */}
        <div className="w-full grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 md:gap-6">
          {FEATURES.map(({ key, slug, Icon }) => (
            <Link
              key={key}
              href={`/features/${slug}` as never}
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
