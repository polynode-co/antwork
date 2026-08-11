'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import {
  LayoutGrid,
  Fingerprint,
  Brain,
  TrendingUp,
  CalendarClock,
  BarChart3,
  type LucideIcon,
} from 'lucide-react'
import { raisedCardClass } from '@/components/ui/raised-button'

const FEATURES: Array<{ key: string; Icon: LucideIcon }> = [
  { key: 'workspaces', Icon: LayoutGrid },
  { key: 'voiceProfiles', Icon: Fingerprint },
  { key: 'memory', Icon: Brain },
  { key: 'dataDriven', Icon: TrendingUp },
  { key: 'scheduling', Icon: CalendarClock },
  { key: 'analytics', Icon: BarChart3 },
]

export function FeatureGrid() {
  const t = useTranslations('aiNative.featureGrid')

  return (
    <section className="px-6 md:px-12 lg:px-[72px] py-20 md:py-28 bg-[#FDFCF9]">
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
          {FEATURES.map(({ key, Icon }) => (
            <div key={key} className={raisedCardClass('flex flex-col gap-4 p-7 md:p-8')}>
              <span className="inline-flex items-center justify-center w-11 h-11 bg-[#FFF1E8] border-[1.5px] border-[#1A1A1A]">
                <Icon className="w-5 h-5 text-[#FF6D1F]" strokeWidth={2} />
              </span>
              <h3 className="text-[22px] font-semibold text-[#1A1A1A] tracking-[-0.01em]">
                {t(`items.${key}.title`)}
              </h3>
              <p className="font-sans text-[14px] text-[#555555] leading-[1.6]">
                {t(`items.${key}.description`)}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
