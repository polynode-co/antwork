'use client'

import { ChevronDown, Plug, Sparkles } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { flatButtonClass } from '@/components/ui/flat-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { routinePlatforms } from './routine-sentence'
import { AiLogo, PlatformIcon } from './routine-visuals'
import type { RoutineSuggestion, SuggestedAi } from './routine-suggestions'

type Translate = (key: string, values?: Record<string, string | number>) => string

/**
 * Ready-made routines for the AIs the user connected (`routine-suggestions.ts`),
 * as rows (Pencil bDy07 "Suggested for you", CcT87 "Or start from one of
 * these"): the job in a line, the networks it posts to, how it runs, and
 * "Use this", which opens the New routine page filled in. Nothing is saved
 * until the user saves it there.
 */
export function RoutineSuggestionsPanel(props: {
  suggestions: RoutineSuggestion[]
  ais: SuggestedAi[]
  ai: SuggestedAi | null
  onPickAi: (id: string) => void
  /** The New routine page for this suggestion. */
  hrefFor: (s: RoutineSuggestion) => string
  platformOf: (id: string) => string | undefined
  accountCount: number
  workspaceId: string
  /** `empty`: the first-visit page, where the AI picker and how-it-runs label stay out. */
  variant: 'list' | 'empty'
  t: Translate
}) {
  const { t, ai, suggestions, variant } = props
  if (suggestions.length === 0) return null
  const list = variant === 'list'

  const runsIn = ai
    ? `${ai.name} · ${ai.trigger === 'own_scheduler' ? t('list.ownSchedule') : t('list.antworkStarts')}`
    : null

  return (
    <section className="flex flex-col" aria-label={list ? t('suggestions.title') : t('emptyState.suggestionsTitle')}>
      <div className="flex flex-wrap items-center justify-between gap-3 pb-2.5 border-b border-rule">
        <h2 className="font-sans text-[14px] text-ink">
          <span className="font-medium">{list ? t('suggestions.title') : t('emptyState.suggestionsTitle')}</span>
          <span className="text-ink-soft">
            {' · '}
            {list
              ? t('list.suggestionsFrom', { count: props.accountCount })
              : t('emptyState.suggestionsFor', { count: props.accountCount })}
          </span>
        </h2>
        {list &&
          (props.ais.length > 1 ? (
            <div className="flex items-center gap-2">
              <span className="font-sans text-[13px] text-ink-soft">{t('suggestions.forAi')}</span>
              <DropdownMenu>
                <DropdownMenuTrigger className={flatButtonClass('neutral', 'sm', 'gap-2')}>
                  {ai && <AiLogo ai={ai} size={14} />}
                  {ai?.name}
                  <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  {props.ais.map((a) => (
                    <DropdownMenuItem key={a.id} onSelect={() => props.onPickAi(a.id)}>
                      <AiLogo ai={a} size={14} />
                      {a.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : ai ? (
            <span className="flex items-center gap-2 font-sans text-[13px] text-ink-soft">
              {t('suggestions.forAi')}
              <span className={flatButtonClass('neutral', 'sm', 'pointer-events-none')}>
                <AiLogo ai={ai} size={14} />
                {ai.name}
              </span>
            </span>
          ) : (
            <Link
              href={`/workspace/${props.workspaceId}/connections`}
              className="flex items-center gap-1.5 font-sans text-[12.5px] font-medium text-flame hover:underline"
            >
              <Plug className="w-3.5 h-3.5" />
              {t('suggestions.connectAi')}
            </Link>
          ))}
      </div>

      <ul className="flex flex-col">
        {suggestions.map((s) => (
          <li key={s.key} className="flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 py-3 border-b border-rule">
            <Sparkles className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden />
            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
              <span className="font-sans text-[13.5px] font-medium text-ink">{t(`suggestions.presets.${s.key}.name`)}</span>
              <span className="font-sans text-[13px] text-ink-soft">{t(`suggestions.presets.${s.key}.why`)}</span>
            </div>
            <span className="flex items-center gap-1.5 shrink-0 ml-8 sm:ml-0">
              {routinePlatforms(s.accountIds, props.platformOf).map((p) => (
                <PlatformIcon key={p} platform={p} size={14} />
              ))}
            </span>
            {list && runsIn && (
              <span className="hidden lg:block shrink-0 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-muted">{runsIn}</span>
            )}
            <Link href={props.hrefFor(s)} className={flatButtonClass('neutral', 'sm', 'shrink-0')}>
              {t('suggestions.use')}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
