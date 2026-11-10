'use client'

import Image from 'next/image'
import { Lightbulb, Plug } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { cadencePhrase, platformName, routinePlatforms } from './routine-sentence'
import type { RoutineSuggestion, SuggestedAi, SuggestionKey } from './routine-suggestions'
import type { Draft } from './routine-panels'

type Translate = (key: string, values?: Record<string, string | number>) => string

/**
 * "Suggested for you" on the Autopilot page: ready-made routines for the AIs
 * the user connected (`routine-suggestions.ts`). Full cards on an empty page,
 * a compact row once the user has routines. A card only fills the New routine
 * form; the user saves it.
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
            howItRuns={howItRuns}
            cadence={cadencePhrase(
              s.draft.cadenceKind === 'weekly'
                ? { kind: 'weekly', days: s.draft.days, time: s.draft.time, timezone: props.timezone }
                : { kind: 'interval', everyDays: s.draft.everyDays, time: s.draft.time, timezone: props.timezone },
              props.locale,
              t,
            )}
            platforms={routinePlatforms(s.accountIds, props.platformOf).map(platformName)}
            onUse={() => props.onUse(draftFor(s))}
            t={t}
          />
        ))}
      </div>
    </section>
  )
}

function SuggestionCard(props: {
  suggestion: RoutineSuggestion
  compact?: boolean
  howItRuns: string
  cadence: string
  platforms: string[]
  onUse: () => void
  t: Translate
}) {
  const { t, suggestion: s } = props
  const key: SuggestionKey = s.key
  return (
    <button
      type="button"
      onClick={props.onUse}
      className="group flex flex-col gap-2 text-left bg-white border border-rule rounded-[12px] px-4 py-3.5 hover:border-ink transition-colors"
    >
      <span className="font-sans text-[14px] font-semibold leading-[1.3] text-ink">{t(`suggestions.presets.${key}.name`)}</span>
      {!props.compact && (
        <span className="font-sans text-[13px] leading-[1.45] text-ink-soft">{t(`suggestions.presets.${key}.why`)}</span>
      )}
      <span className="flex flex-wrap gap-1.5">
        {[...props.platforms, props.cadence, t('chips.draft')].map((c) => (
          <span key={c} className="px-1.5 py-0.5 rounded-[5px] bg-[#F1EDE5] font-sans text-[11px] text-ink-muted">
            {c}
          </span>
        ))}
      </span>
      {!props.compact && <span className="font-sans text-[12px] text-ink-muted">{props.howItRuns}</span>}
      <span className="font-sans text-[12.5px] font-semibold text-flame group-hover:underline">{t('suggestions.use')} →</span>
    </button>
  )
}

function AiLogo({ ai }: { ai: SuggestedAi }) {
  return (
    <Image
      src={ai.logo}
      alt=""
      width={14}
      height={14}
      unoptimized
      className={cn('h-3.5 w-3.5 object-contain', ai.invert && 'brightness-0')}
    />
  )
}
