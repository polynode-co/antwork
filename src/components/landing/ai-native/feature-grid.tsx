'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import {
  ArrowRight,
  CalendarClock,
  Globe,
  Image as ImageIcon,
  Layers,
  Pencil,
  type LucideIcon,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { raisedCardClass } from '@/components/ui/raised-button'
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations'
import { MotionScope, Reveal } from './mock-motion'

/**
 * What Antwork does, shown rather than listed.
 *
 * The previous version ranked six features but still described them in prose,
 * and four of the six (drafting, scheduling, analytics, workspaces) are what any
 * scheduler claims. This one leads with the four things that only work because
 * Antwork lives inside the reader's AI, each with a small picture of it
 * happening, and demotes the expected ones to a single "also included" line.
 *
 * Design source: `antwork.pen`, node `aglbt` ("Section - What it does (v2)").
 *
 * Each picture loops while it is on screen (`mock-motion.tsx`): the question
 * arrives first, then the panel, then the details in the order a reader's eye
 * would take them; it holds, fades, and plays again. Reduced motion and no
 * JavaScript get the static picture.
 *
 * The pictures are decorative mock UI, so they are `aria-hidden`; the kicker,
 * title and body carry the meaning for screen readers. Each card still links to
 * its feature page, as the old cards did.
 *
 * Copy constraints this keeps: the AI helps and the person stays the author
 * (never "writes it for you"), no stored "voice profile" (voice comes from each
 * account's recent posts, read fresh every time), and no figure that is not
 * derived from code: the platform count is `PLATFORM_TEXT_LIMITS`.
 */

const PLATFORM_COUNT = Object.keys(PLATFORM_TEXT_LIMITS).length

/** Platform accent bars in the mocks. Brand colours, not theme tokens. */
const BAR = {
  linkedin: 'bg-[#0A66C2]',
  x: 'bg-ink',
  threads: 'bg-[#8C857D]',
  instagram: 'bg-[#D6249F]',
} as const

type Bar = keyof typeof BAR

export function FeatureGrid() {
  const t = useTranslations('aiNative.featureGrid')

  return (
    <section
      id="features"
      className="scroll-mt-24 px-6 md:px-12 lg:px-[120px] py-20 md:py-24 bg-paper"
    >
      <div className="max-w-[1200px] mx-auto flex flex-col gap-10 md:gap-12">
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="flex flex-col gap-3">
            <span className="font-mono text-[11px] font-semibold tracking-[0.12em] uppercase text-flame">
              {t('eyebrow')}
            </span>
            <h2 className="font-ibm-plex text-[32px] md:text-[44px] font-bold leading-[1.09] tracking-[-0.01em] text-ink">
              {t('titleLine1')}
              <br />
              {t('titleLine2')}
            </h2>
          </div>
          <p className="lg:w-[300px] shrink-0 font-sans text-[15px] leading-[23px] text-ink-muted">
            {t('aside')}
          </p>
        </div>

        <div className="flex flex-col lg:flex-row gap-5 items-stretch">
          <FeatureCard
            href="/features/mcp-apps"
            className="lg:w-[688px] lg:shrink-0"
            kicker={t('cards.panels.kicker')}
            title={t('cards.panels.title')}
            body={t('cards.panels.body')}
            cycleMs={CALENDAR_CYCLE}
          >
            <CalendarMock />
          </FeatureCard>
          <FeatureCard
            href="/features/voice-profiles"
            className="flex-1"
            kicker={t('cards.voice.kicker')}
            title={t('cards.voice.title')}
            body={t('cards.voice.body')}
            cycleMs={VOICE_CYCLE}
          >
            <ReadThenDraftMock />
          </FeatureCard>
        </div>

        <div className="flex flex-col lg:flex-row gap-5 items-stretch">
          <FeatureCard
            href="/features/ai-content"
            className="lg:w-[492px] lg:shrink-0"
            kicker={t('cards.fanout.kicker')}
            title={t('cards.fanout.title')}
            body={t('cards.fanout.body')}
            cycleMs={FANOUT_CYCLE}
          >
            <FanOutMock />
          </FeatureCard>
          <FeatureCard
            href="/features/analytics"
            className="flex-1"
            kicker={t('cards.analytics.kicker')}
            title={t('cards.analytics.title')}
            body={t('cards.analytics.body')}
            cycleMs={ANALYTICS_CYCLE}
          >
            <AnalyticsMock />
          </FeatureCard>
        </div>

        <AlsoIncluded />
      </div>
    </section>
  )
}

function FeatureCard({
  href,
  className,
  kicker,
  title,
  body,
  cycleMs,
  children,
}: {
  href: '/features/mcp-apps' | '/features/voice-profiles' | '/features/ai-content' | '/features/analytics'
  className?: string
  kicker: string
  title: string
  body: string
  /** When the picture's last element settles; see the *_CYCLE constants. */
  cycleMs: number
  children: React.ReactNode
}) {
  return (
    <Link
      href={href}
      className={raisedCardClass(cn('group flex flex-col overflow-hidden !bg-white', className))}
    >
      <div
        aria-hidden
        className="flex items-center justify-center min-h-[240px] lg:h-[328px] p-5 md:p-6 bg-band border-b border-rule-strong overflow-hidden"
      >
        <MotionScope className="w-full" cycleMs={cycleMs}>
          {children}
        </MotionScope>
      </div>
      <div className="flex flex-col gap-2 px-6 md:px-7 pt-6 pb-7">
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-flame">
          {kicker}
        </span>
        <h3 className="flex items-center gap-2 font-ibm-plex text-[20px] md:text-[22px] font-bold text-ink">
          {title}
          <ArrowRight
            className="w-4 h-4 shrink-0 text-flame opacity-0 -translate-x-1 transition-all group-hover:opacity-100 group-hover:translate-x-0"
            aria-hidden
          />
        </h3>
        <p className="font-sans text-[15px] leading-[23px] text-ink-soft">{body}</p>
      </div>
    </Link>
  )
}

/* ─── Mocks ───────────────────────────────────────────────────────────────── */

/*
 * Each mock's timeline, and the moment its last element settles. The loop in
 * `mock-motion.tsx` holds the finished picture from that moment, so these are
 * computed from the same numbers the Reveals use rather than typed twice.
 */
const REVEAL_MS = 480
const CAL = { panel: 180, chips: 480, step: 110, count: 6 }
const CALENDAR_CYCLE = CAL.chips + (CAL.count - 1) * CAL.step + REVEAL_MS
const VOICE = { arrow: 480, draft: 620, lines: 800, step: 120, count: 6, line: 380 }
const VOICE_CYCLE = VOICE.lines + (VOICE.count - 1) * VOICE.step + VOICE.line
const FAN = { rows: 260, rowStep: 140, status: 820, statusStep: 170, nudge: 420 }
const FANOUT_CYCLE = FAN.status + 2 * FAN.statusStep + REVEAL_MS + FAN.nudge
const BARS = { panel: 200, first: 480, step: 130, grow: 760 }
const ANALYTICS_CYCLE = BARS.first + 3 * BARS.step + BARS.grow

function AskBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex justify-end">
      <Reveal
        as="span"
        variant="pop"
        className="px-3 py-2 bg-[#EEEBE2] rounded-[9px] font-sans text-[13px] font-semibold text-ink"
      >
        {children}
      </Reveal>
    </div>
  )
}

const monoMeta = 'font-mono text-[9px] font-semibold tracking-[0.14em] uppercase text-[#8C857D]'

function Chip({ bar, platform, detail, compact }: { bar: Bar; platform: string; detail: string; compact?: boolean }) {
  return (
    <div
      className={cn(
        'flex items-center bg-white border border-rule-strong rounded-[3px] min-w-0',
        compact ? 'gap-[5px] px-1.5 py-[5px]' : 'gap-2.5 px-3 py-2.5',
      )}
    >
      <span className={cn('w-[3px] shrink-0 rounded-[1px]', compact ? 'h-[22px]' : 'h-[26px]', BAR[bar])} />
      <span className="flex flex-col gap-px min-w-0">
        <span className={cn('font-sans font-semibold text-ink truncate', compact ? 'text-[10.5px]' : 'text-[12.5px]')}>
          {platform}
        </span>
        <span
          className={cn(
            'text-ink-muted truncate',
            compact ? 'font-mono text-[9.5px]' : 'font-sans text-[11px]',
          )}
        >
          {detail}
        </span>
      </span>
    </div>
  )
}

function CalendarMock() {
  const t = useTranslations('aiNative.featureGrid.cards.panels')
  const days: Array<[string, Array<[Bar, string, string]>]> = [
    ['mon', [['linkedin', 'LinkedIn', '9:00']]],
    ['tue', [['x', 'X', '12:30'], ['threads', 'Threads', '17:00']]],
    ['wed', []],
    ['thu', [['linkedin', 'LinkedIn', '9:00'], ['instagram', 'Instagram', '18:00']]],
    ['fri', [['x', 'X', '11:00']]],
  ]
  // Chips land in reading order, left to right, one beat apart.
  let beat = 0
  return (
    <div className="w-full flex flex-col gap-3">
      <AskBubble>{t('ask')}</AskBubble>
      <Reveal delay={CAL.panel} className="flex flex-col gap-2.5 p-3 bg-white border-[1.5px] border-ink rounded-[4px]">
        <div className="flex items-center justify-between">
          <span className="font-sans text-[12px] font-semibold text-ink">{t('week')}</span>
          <span className={monoMeta}>Antwork</span>
        </div>
        <div className="flex gap-1.5">
          {days.map(([day, posts]) => (
            <div
              key={day}
              className={cn(
                'flex-1 min-w-0 h-[128px] flex-col gap-[5px] p-1.5 bg-paper rounded-[3px]',
                // Five columns at phone width truncate every chip to "Li…".
                // Three days read; the other two join from `sm` up.
                day === 'wed' || day === 'fri' ? 'hidden sm:flex' : 'flex',
              )}
            >
              <span className={monoMeta}>{t(`days.${day}`)}</span>
              {posts.map(([bar, platform, time]) => (
                <Reveal key={platform + time} variant="pop" delay={CAL.chips + beat++ * CAL.step}>
                  <Chip compact bar={bar} platform={platform} detail={time} />
                </Reveal>
              ))}
            </div>
          ))}
        </div>
      </Reveal>
    </div>
  )
}

function Lines({ widths, color, drawFrom }: { widths: string[]; color: string; drawFrom?: number }) {
  return (
    <>
      {widths.map((w, i) =>
        drawFrom === undefined ? (
          <span key={i} className={cn('block h-[5px] rounded-[2px]', color, w)} />
        ) : (
          // Drawn left to right, a line at a time: the draft being written.
          <Reveal
            key={i}
            as="span"
            variant="grow"
            duration={VOICE.line}
            delay={drawFrom + i * VOICE.step}
            className={cn('block h-[5px] rounded-[2px]', color, w)}
          />
        ),
      )}
    </>
  )
}

function ReadThenDraftMock() {
  const t = useTranslations('aiNative.featureGrid.cards.voice')
  const recent = [
    ['w-full', 'w-[90px]', 'w-[60px]'],
    ['w-full', 'w-[110px]', 'w-[40px]'],
    ['w-full', 'w-[70px]', 'w-[80px]'],
  ]
  return (
    <div className="w-full flex items-center gap-3.5">
      <div className="flex-1 flex flex-col gap-1.5">
        <span className={monoMeta}>{t('recent')}</span>
        {recent.map((widths, i) => (
          // The fade that says "older" sits on an inner element: Reveal owns
          // the outer opacity while it plays.
          <Reveal key={i} variant="slide" delay={i * 130}>
            <div
              className="flex flex-col gap-[5px] p-2 bg-white border border-rule-strong rounded-[3px]"
              style={{ opacity: 1 - i * 0.2 }}
            >
              <Lines widths={widths} color="bg-rule-strong" />
            </div>
          </Reveal>
        ))}
      </div>
      <Reveal as="span" variant="slide" delay={VOICE.arrow} className="shrink-0">
        <ArrowRight className="w-[18px] h-[18px] text-flame" strokeWidth={2} />
      </Reveal>
      <Reveal variant="pop" delay={VOICE.draft} className="flex-1 flex flex-col gap-1.5">
        <span className={cn(monoMeta, 'text-flame')}>{t('draft')}</span>
        <div className="flex flex-col gap-1.5 p-2.5 bg-white border-[1.5px] border-flame rounded-[3px]">
          <Lines
            widths={['w-full', 'w-[100px]', 'w-full', 'w-[70px]', 'w-full', 'w-[50px]']}
            color="bg-[#FFD9C2]"
            drawFrom={VOICE.lines}
          />
        </div>
      </Reveal>
    </div>
  )
}

function FanOutMock() {
  const t = useTranslations('aiNative.featureGrid.cards.fanout')
  const targets: Array<[Bar, string, boolean]> = [
    ['linkedin', 'LinkedIn', true],
    ['x', 'X', true],
    ['instagram', 'Instagram', false],
  ]
  return (
    <div className="w-full flex flex-col gap-3">
      <AskBubble>{t('ask')}</AskBubble>
      <div className="flex flex-col bg-white border-[1.5px] border-ink rounded-[4px]">
        {targets.map(([bar, platform, ok], i) => (
          <Reveal
            key={platform}
            variant="slide"
            delay={FAN.rows + i * FAN.rowStep}
            className="flex items-center gap-2.5 px-3 py-2.5 border-b border-rule last:border-b-0"
          >
            <span className={cn('w-[3px] h-[26px] shrink-0 rounded-[1px]', BAR[bar])} />
            <span className="flex-1 min-w-0 flex flex-col gap-px">
              <span className="font-sans text-[12.5px] font-semibold text-ink">{platform}</span>
              <span className="font-sans text-[11px] text-ink-muted">{t('ownDraft')}</span>
            </span>
            {/* Statuses land after all three rows: the answer comes after the
                question. The failure lands last and nudges, and the two
                scheduled ones next to it are the point. */}
            <Reveal
              as="span"
              variant={ok ? 'pop' : 'shake'}
              delay={FAN.status + i * FAN.statusStep}
              className={cn(
                'inline-flex items-center gap-[5px] px-[7px] py-[3px] rounded-[3px] shrink-0',
                ok ? 'bg-flame-tint' : 'bg-[#FBE9E7]',
              )}
            >
              <span className={cn('w-1.5 h-1.5 rounded-full', ok ? 'bg-flame' : 'bg-[#B3261E]')} />
              <span
                className={cn(
                  'font-sans text-[11px] font-semibold whitespace-nowrap',
                  ok ? 'text-ink' : 'text-[#B3261E]',
                )}
              >
                {ok ? t('scheduled') : t('reconnect')}
              </span>
            </Reveal>
          </Reveal>
        ))}
      </div>
    </div>
  )
}

function AnalyticsMock() {
  const t = useTranslations('aiNative.featureGrid.cards.analytics')
  /** Illustrative only: bar lengths are relative, and no figure is shown. */
  const rows: Array<[string, string, number]> = [
    ['p1', 'LinkedIn', 100],
    ['p2', 'LinkedIn', 78],
    ['p3', 'X', 55],
    ['p4', 'Threads', 38],
  ]
  return (
    <div className="w-full flex flex-col gap-3">
      <AskBubble>{t('ask')}</AskBubble>
      <Reveal delay={BARS.panel} className="flex flex-col gap-[9px] p-3.5 bg-white border-[1.5px] border-ink rounded-[4px]">
        <div className="flex items-start justify-between gap-3">
          <span className="font-sans text-[12px] font-semibold text-ink">{t('head')}</span>
          <span className={monoMeta}>{t('by')}</span>
        </div>
        {rows.map(([key, platform, pct], i) => (
          <div key={key} className="flex items-center gap-3">
            <span className="w-[46%] sm:w-[230px] shrink-0 flex flex-col gap-px min-w-0">
              <span className={cn('font-sans text-[12px] text-ink truncate', i === 0 && 'font-semibold')}>
                {t(`posts.${key}`)}
              </span>
              <span className="font-sans text-[10.5px] text-ink-muted">{platform}</span>
            </span>
            <span className="flex-1 h-2.5">
              <Reveal
                as="span"
                variant="grow"
                duration={BARS.grow}
                delay={BARS.first + i * BARS.step}
                className={cn('block h-2.5 rounded-[2px]', i === 0 ? 'bg-flame' : 'bg-rule-strong')}
                style={{ width: `${pct}%` }}
              />
            </span>
          </div>
        ))}
      </Reveal>
    </div>
  )
}

/* ─── Also included ───────────────────────────────────────────────────────── */

function AlsoIncluded() {
  const t = useTranslations('aiNative.featureGrid.also')
  const items: Array<[LucideIcon, string]> = [
    [CalendarClock, 'scheduling'],
    [Globe, 'platforms'],
    [Layers, 'workspaces'],
    [ImageIcon, 'media'],
    [Pencil, 'edit'],
  ]
  return (
    <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-3 md:gap-x-7 md:gap-y-3 pt-5 border-t border-rule-strong">
      <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
        {t('label')}
      </span>
      {items.map(([Icon, key]) => (
        <span key={key} className="inline-flex items-center gap-[7px] font-sans text-[14px] text-ink-soft">
          <Icon className="w-[15px] h-[15px] shrink-0" strokeWidth={2} />
          {t(key, { count: PLATFORM_COUNT })}
        </span>
      ))}
    </div>
  )
}
