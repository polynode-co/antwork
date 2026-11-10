'use client'

import Image from 'next/image'
import { AlarmClock, ArrowRight, Bot, Briefcase, CalendarCheck, FilePenLine, Lightbulb, MessageSquare, Plug, Sparkles, TrendingUp, Zap, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { cadencePhrase, platformName, routinePlatforms, weekdayName } from './routine-sentence'
import type { RoutineSuggestion, SuggestedAi, SuggestionKey } from './routine-suggestions'
import type { Draft } from './routine-panels'

type Translate = (key: string, values?: Record<string, string | number>) => string

/**
 * "Suggested for you" on the Autopilot page: ready-made routines for the AIs
 * the user connected (`routine-suggestions.ts`). Full cards on an empty page,
 * a compact row once the user has routines. A card only fills the New routine
 * form; the user saves it.
 *
 * Each card shows the job as a picture (Pencil "Autopilot · Suggested for you
 * (with logos)", x5Gk7S): the AI's logo, an arrow, the logo of every network it
 * posts to, and the week with its run days lit, so the cadence reads without
 * the sentence.
 */
export function RoutineSuggestionsPanel(props: {
  suggestions: RoutineSuggestion[]
  ais: SuggestedAi[]
  ai: SuggestedAi | null
  onPickAi: (id: string) => void
  onUse: (draft: Partial<Draft>) => void
  platformOf: (id: string) => string | undefined
  workspaceId: string
  timezone: string
  locale: string
  compact?: boolean
  t: Translate
}) {
  const { t, ai, suggestions, compact } = props
  if (suggestions.length === 0) return null

  const draftFor = (s: RoutineSuggestion): Partial<Draft> => ({
    ...s.draft,
    name: t(`suggestions.presets.${s.key}.name`),
    brief: t(`suggestions.presets.${s.key}.brief`),
    triggerKind: ai?.trigger ?? 'own_scheduler',
  })

  const howItRuns = ai
    ? t(`suggestions.howItRuns.${ai.trigger}`, { ai: ai.name })
    : t('suggestions.howItRuns.none')

  return (
    <section className="flex flex-col gap-3" aria-label={t('suggestions.title')}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex items-center gap-2 min-w-0">
          <Lightbulb className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-[#8C857D]">{t('suggestions.title')}</h2>
        </div>
        {props.ais.length > 1 ? (
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label={t('suggestions.forAi')}>
            <span className="font-sans text-[12px] text-ink-muted mr-1">{t('suggestions.forAi')}</span>
            {props.ais.map((a) => (
              <button
                key={a.id}
                type="button"
                role="radio"
                aria-checked={ai?.id === a.id}
                onClick={() => props.onPickAi(a.id)}
                className={cn(
                  'flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-sans text-[12px] transition-colors',
                  ai?.id === a.id ? 'border-ink bg-paper text-ink font-semibold' : 'border-[#D8D3C9] bg-band text-ink-soft hover:border-ink',
                )}
              >
                <AiLogo ai={a} />
                {a.name}
              </button>
            ))}
          </div>
        ) : ai ? (
          <span className="flex items-center gap-1.5 font-sans text-[12px] text-ink-muted">
            {t('suggestions.forAi')}
            <AiLogo ai={ai} />
            <span className="font-semibold text-ink">{ai.name}</span>
          </span>
        ) : (
          <Link
            href={`/workspace/${props.workspaceId}/connections`}
            className="flex items-center gap-1.5 font-sans text-[12px] font-semibold text-flame hover:underline"
          >
            <Plug className="w-3.5 h-3.5" />
            {t('suggestions.connectAi')}
          </Link>
        )}
      </div>

      <div className={cn('grid gap-3', compact ? 'sm:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-2')}>
        {suggestions.map((s) => (
          <SuggestionCard
            key={s.key}
            suggestion={s}
            compact={compact}
            ai={ai}
            howItRuns={howItRuns}
            when={whenLabel(s, props.timezone, props.locale, t)}
            platforms={routinePlatforms(s.accountIds, props.platformOf)}
            onUse={() => props.onUse(draftFor(s))}
            t={t}
          />
        ))}
      </div>
    </section>
  )
}

const LOOK: Record<SuggestionKey, { icon: LucideIcon; tint: string }> = {
  weeklyRecap: { icon: CalendarCheck, tint: 'bg-[#FFF1E8]' },
  linkedinRhythm: { icon: Briefcase, tint: 'bg-[#EAF2FB]' },
  xWeekdays: { icon: Zap, tint: 'bg-[#F1F1F1]' },
  bestPostAgain: { icon: TrendingUp, tint: 'bg-[#EEF7EE]' },
  monthlyNews: { icon: Sparkles, tint: 'bg-[#F5EEFB]' },
}

const MAX_PLATFORM_LOGOS = 8

/** "Fri 16:00", "Mon, Wed 09:00", "Every weekday at 12:00", "Every 30 days at 11:00". */
function whenLabel(s: RoutineSuggestion, timezone: string, locale: string, t: Translate): string {
  const d = s.draft
  if (d.cadenceKind !== 'weekly') {
    return cadencePhrase({ kind: 'interval', everyDays: d.everyDays, time: d.time, timezone }, locale, t)
  }
  const days = [...d.days].sort((a, b) => a - b)
  if (days.length >= 5) return cadencePhrase({ kind: 'weekly', days, time: d.time, timezone }, locale, t)
  return `${days.map((n) => weekdayName(n, locale, 'short')).join(', ')} ${d.time}`
}

function SuggestionCard(props: {
  suggestion: RoutineSuggestion
  compact?: boolean
  ai: SuggestedAi | null
  howItRuns: string
  when: string
  platforms: string[]
  onUse: () => void
  t: Translate
}) {
  const { t, suggestion: s, ai } = props
  const key: SuggestionKey = s.key
  const look = LOOK[key]
  const Icon = look.icon
  const shown = props.platforms.slice(0, MAX_PLATFORM_LOGOS)
  const more = props.platforms.length - shown.length
  const weekly = s.draft.cadenceKind === 'weekly'
  return (
    <button
      type="button"
      onClick={props.onUse}
      className="group flex flex-col text-left bg-white border border-rule rounded-[8px] overflow-hidden hover:border-ink transition-colors"
    >
      <span className={cn('flex items-center justify-between gap-3 px-4 py-3', look.tint)}>
        <span className="flex items-center gap-2 min-w-0">
          <span className="flex items-center justify-center w-[34px] h-[34px] shrink-0 bg-white border border-rule rounded-[8px]">
            {ai ? <AiLogo ai={ai} size={20} /> : <Bot className="w-5 h-5 text-[#8C857D]" />}
          </span>
          <ArrowRight className="w-4 h-4 shrink-0 text-[#8C857D]" aria-hidden />
          <span className="flex flex-wrap items-center gap-[5px]" aria-label={props.platforms.map(platformName).join(', ')}>
            {shown.map((p) => (
              <PlatformDot key={p} platform={p} />
            ))}
            {more > 0 && (
              <span className="flex items-center h-7 px-2 rounded-full bg-white border border-rule font-sans text-[12px] font-semibold text-ink-muted">
                +{more}
              </span>
            )}
          </span>
        </span>
        {weekly && <WeekStrip days={s.draft.days} />}
      </span>

      <span className="flex flex-col gap-1.5 px-4 pt-3.5 pb-1">
        <span className="flex items-center gap-2">
          <Icon className="w-4 h-4 shrink-0 text-flame" aria-hidden />
          <span className="font-ibm-plex text-[15px] font-bold leading-[1.3] text-ink">{t(`suggestions.presets.${key}.name`)}</span>
        </span>
        {!props.compact && (
          <span className="font-sans text-[13px] leading-[1.45] text-ink-soft">{t(`suggestions.presets.${key}.why`)}</span>
        )}
        {!props.compact && (
          <span className="flex items-center gap-1.5 pt-0.5 font-sans text-[12px] text-ink-muted">
            {ai && <AiLogo ai={ai} size={13} />}
            {props.howItRuns}
          </span>
        )}
      </span>

      <span className="flex flex-wrap items-center justify-between gap-2 px-4 pt-2.5 pb-3.5">
        <span className="flex flex-wrap items-center gap-1.5">
          <Chip icon={AlarmClock} label={props.when} />
          <Chip icon={FilePenLine} label={t('chips.draft')} />
        </span>
        <span className="flex items-center gap-1.5 px-3.5 py-2 rounded-[6px] bg-flame font-sans text-[13px] font-semibold text-white group-hover:bg-[#FF8A4C] transition-colors">
          {t('suggestions.use')}
          <ArrowRight className="w-3.5 h-3.5" aria-hidden />
        </span>
      </span>
    </button>
  )
}

function Chip({ icon: Icon, label }: { icon: LucideIcon; label: string }) {
  return (
    <span className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#F1EDE5] font-sans text-[12px] text-ink">
      <Icon className="w-3 h-3 text-[#8C857D]" aria-hidden />
      {label}
    </span>
  )
}

function PlatformDot({ platform }: { platform: string }) {
  const logo = getPlatformLogo(platform)
  return (
    <span className="flex items-center justify-center w-7 h-7 rounded-full bg-white border border-rule" title={platformName(platform)}>
      {logo ? (
        <Image
          src={logo}
          alt=""
          width={16}
          height={16}
          unoptimized
          className={cn('w-4 h-4 object-contain', platformLogoNeedsInvert(platform) && 'dark:invert')}
        />
      ) : (
        <MessageSquare className="w-3.5 h-3.5 text-[#8C857D]" />
      )}
    </span>
  )
}

/** The seven days, Monday first, with the run days lit. */
function WeekStrip({ days }: { days: number[] }) {
  return (
    <span className="hidden sm:flex items-center gap-[3px] shrink-0" aria-hidden>
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, i) => {
        const on = days.includes(i + 1)
        return (
          <span
            key={i}
            className={cn(
              'flex items-center justify-center w-5 h-[22px] rounded-[4px] font-sans text-[10.5px] font-semibold',
              on ? 'bg-flame text-white' : 'bg-white/60 text-[#A8A29B]',
            )}
          >
            {d}
          </span>
        )
      })}
    </span>
  )
}

function AiLogo({ ai, size = 14 }: { ai: SuggestedAi; size?: number }) {
  return (
    <Image
      src={ai.logo}
      alt=""
      width={size}
      height={size}
      unoptimized
      style={{ width: size, height: size }}
      className={cn('object-contain shrink-0', ai.invert && 'brightness-0')}
    />
  )
}
