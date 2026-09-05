'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  ArrowRight,
  AtSign,
  Calendar,
  CalendarClock,
  ChartColumn,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  AudioLines,
  SquarePen,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { raisedCardClass } from '@/components/ui/raised-button'
import { LandingIllustration } from './illustration'

/**
 * What Antwork does, ranked.
 *
 * This was six identical cards in a 3x2 grid, which said all six mattered
 * equally and left the reader to work out which one to read. The design ranks
 * them instead: the two things nobody else does get a panel each, and the four
 * everyone expects a scheduler to do become a list you can skim.
 *
 * Interactive panels lead, and lead in flame tint, because "a calendar renders
 * inside the chat" is the claim the rest of the page is arguing for — the chips
 * name all five panels so the claim is countable rather than adjectival.
 *
 * Every card and row still links to its feature page, as before. The whole
 * surface is the target rather than just the "Learn more" text; that link is an
 * affordance, not the hit area.
 */

/** The five MCP-App iframes, named. Chips rather than prose so they count. */
const PANELS: Array<{ key: string; Icon: LucideIcon }> = [
  { key: 'calendar', Icon: Calendar },
  { key: 'postCard', Icon: SquarePen },
  { key: 'media', Icon: ImageIcon },
  { key: 'accounts', Icon: AtSign },
  { key: 'analytics', Icon: ChartColumn },
]

/** The four a reader already expects. */
const ROWS: Array<{ key: string; slug: string; Icon: LucideIcon }> = [
  { key: 'aiContent', slug: 'ai-content', Icon: SquarePen },
  { key: 'scheduling', slug: 'scheduling', Icon: CalendarClock },
  { key: 'analytics', slug: 'analytics', Icon: ChartColumn },
  { key: 'workspaces', slug: 'workspaces', Icon: Layers },
]

export function FeatureGrid() {
  const t = useTranslations('aiNative.featureGrid')

  return (
    <section
      id="features"
      className="scroll-mt-24 px-6 md:px-12 lg:px-[120px] py-20 md:py-[92px] bg-paper"
    >
      <div className="max-w-[1200px] mx-auto flex flex-col items-center gap-10 md:gap-[52px]">
        <div className="flex flex-col items-center gap-3 md:gap-3.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
            {t('eyebrow')}
          </span>
          <h2 className="font-ibm-plex text-[32px] md:text-[44px] font-bold leading-[1.09] text-ink text-center text-balance">
            {t('title')}
          </h2>
        </div>

        {/* One post on a phone, fanning out to every feed. The claim the
            cards below itemize, drawn once. */}
        <LandingIllustration src="/illustrations/publish-everywhere.svg" alt={t('illustration')} />

        <div className="w-full flex flex-col lg:flex-row gap-5 md:gap-7 items-stretch">
          {/* Lead. Flame tint is the only one on the page, so it reads as the
              headline claim rather than one of six. */}
          <Link
            href="/features/mcp-apps"
            className={raisedCardClass(
              'group flex-1 flex flex-col gap-5 p-7 md:p-9 !bg-flame-tint',
            )}
          >
            <div className="flex items-center gap-3.5">
              <span className="inline-flex items-center justify-center w-[38px] h-[38px] shrink-0 bg-paper border-[1.5px] border-ink rounded-[4px]">
                <LayoutGrid className="w-[18px] h-[18px] text-flame" strokeWidth={2} />
              </span>
              <h3 className="font-ibm-plex text-[22px] md:text-[25px] font-bold text-ink">
                {t('items.mcpApps.title')}
              </h3>
            </div>

            <p className="font-sans text-[15px] leading-[25px] text-ink-soft">
              {t('items.mcpApps.description')}
            </p>

            <div className="flex flex-wrap gap-2">
              {PANELS.map(({ key, Icon }) => (
                <span
                  key={key}
                  className="inline-flex items-center gap-1.5 px-[11px] py-[7px] bg-paper border border-[#D8D3C9] rounded-[3px]"
                >
                  <Icon className="w-3 h-3 shrink-0 text-[#8C857D]" strokeWidth={2} />
                  <span className="font-mono text-[10px] text-ink-muted whitespace-nowrap">
                    {t(`panels.${key}`)}
                  </span>
                </span>
              ))}
            </div>

            <LearnMore label={t('learnMore')} className="mt-auto" />
          </Link>

          <Link
            href="/features/voice-profiles"
            className={raisedCardClass(
              'group lg:w-[404px] shrink-0 flex flex-col gap-[18px] p-7 md:p-8',
            )}
          >
            <span className="inline-flex items-center justify-center w-[34px] h-[34px] shrink-0 bg-flame-tint border-[1.5px] border-ink rounded-[4px]">
              <AudioLines className="w-4 h-4 text-flame" strokeWidth={2} />
            </span>
            <h3 className="font-ibm-plex text-[19px] md:text-[21px] font-bold text-ink">
              {t('items.voiceProfiles.title')}
            </h3>
            <p className="font-sans text-[15px] leading-[25px] text-ink-soft">
              {t('items.voiceProfiles.description')}
            </p>
            <LearnMore label={t('learnMore')} className="mt-auto" />
          </Link>
        </div>

        {/* The expected four. One card with hairlines between rows rather than
            four more panels: they are a list of capabilities, and four more
            raised objects would say each weighs what the two above do. */}
        <div className="w-full flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
          {ROWS.map(({ key, slug, Icon }) => (
            <Link
              key={key}
              href={`/features/${slug}` as never}
              className="group flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-[22px] px-5 sm:px-7 py-5 sm:py-6 border-b border-rule last:border-b-0 transition-colors hover:bg-band"
            >
              <span className="inline-flex items-center justify-center w-8 h-8 shrink-0 bg-flame-tint border-[1.5px] border-ink rounded-[4px]">
                <Icon className="w-[15px] h-[15px] text-flame" strokeWidth={2} />
              </span>
              <h3 className="sm:w-[230px] sm:shrink-0 font-sans text-[16px] font-semibold text-ink">
                {t(`items.${key}.title`)}
              </h3>
              <p className="flex-1 font-sans text-[14px] leading-[22px] text-ink-soft">
                {t(`items.${key}.description`)}
              </p>
              <ArrowRight
                className="hidden sm:block w-4 h-4 shrink-0 text-flame transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </Link>
          ))}
        </div>
      </div>
    </section>
  )
}

function LearnMore({ label, className }: { label: string; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[7px] font-sans text-[13px] font-semibold text-flame',
        className,
      )}
    >
      {label}
      <ArrowRight
        className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </span>
  )
}
