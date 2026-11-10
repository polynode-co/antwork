'use client'

import { useEffect, useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { AlarmClock, BellRing, BookOpen, Bot, Check, ChevronDown, Copy, Globe, Loader2, Lock, Minus, MousePointerClick, Plus, Repeat, ShieldCheck, Sparkles, Webhook, X, Zap } from 'lucide-react'
import { Panel, PanelHeader, readoutClass } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import { timezoneOptions, zoneLabel } from '@/lib/timezones'
import { TimeField } from '@/components/workspace/compose/date-time-picker'
import {
  MAX_INTERVAL_DAYS,
  MAX_POSTS_PER_RUN,
  MAX_ROUTINE_BRIEF,
  MAX_ROUTINE_NAME,
  ROUTINE_MODES,
  type RoutineCadence,
  type RoutineMode,
} from '@/lib/routines/cadence'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import { type RoutineTriggerKind } from '@/lib/routines/trigger'
import { clientLabel, routineSentence, weekdayName } from './routine-sentence'
import { AiLogo } from './routine-visuals'

/**
 * The Routines page's side panel: the routine form, the "Set it up in your
 * AI" hand-off and the run history. The list itself is `routines-page.tsx`.
 */

export type Draft = {
  name: string
  brief: string
  accountIds: string[]
  cadenceKind: 'weekly' | 'interval'
  days: number[]
  everyDays: number
  time: string
  timezone: string
  mode: RoutineMode
  maxPostsPerRun: number
  triggerKind: RoutineTriggerKind
  fireUrl: string
  /** Only what the user types; empty on an edit keeps the saved token. */
  token: string
  tokenLast4: string | null
}


const mono = 'font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]'

export function draftFrom(r: PublicRoutine | null, zone: string): Draft {
  if (!r) {
    return { name: '', brief: '', accountIds: [], cadenceKind: 'weekly', days: [1, 3, 5], everyDays: 2, time: '09:00', timezone: zone, mode: 'draft', maxPostsPerRun: 3, triggerKind: 'own_scheduler', fireUrl: '', token: '', tokenLast4: null }
  }
  const c = r.cadence
  return {
    name: r.name,
    brief: r.brief,
    accountIds: r.accountIds,
    cadenceKind: c.kind,
    days: c.kind === 'weekly' ? c.days : [1, 3, 5],
    everyDays: c.kind === 'interval' ? c.everyDays : 2,
    time: c.time,
    timezone: c.timezone,
    mode: r.mode,
    maxPostsPerRun: r.maxPostsPerRun,
    triggerKind: r.trigger?.kind ?? 'own_scheduler',
    fireUrl: r.trigger?.fireUrl ?? '',
    token: '',
    tokenLast4: r.trigger?.tokenLast4 ?? null,
  }
}

export function triggerOf(d: Draft) {
  if (d.triggerKind !== 'claude_routine') return { kind: d.triggerKind }
  return { kind: d.triggerKind, fireUrl: d.fireUrl.trim(), ...(d.token.trim() ? { token: d.token.trim() } : {}) }
}

export function cadenceOf(d: Draft): RoutineCadence {
  return d.cadenceKind === 'weekly'
    ? { kind: 'weekly', days: d.days, time: d.time, timezone: d.timezone }
    : { kind: 'interval', everyDays: d.everyDays, time: d.time, timezone: d.timezone }
}

export type T = ReturnType<typeof useTranslations>

export type RoutineAccount = { id: string; label: string; platform: string }

const sectionLabel = 'font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]'
const fieldClass =
  'w-full bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] px-3 py-2.5 font-sans text-[14px] text-ink ' +
  'placeholder:text-[#A8A29B] focus:outline-none focus:border-ink focus:shadow-[0_2px_0_0_theme(colors.lift)]'
const hintClass = 'font-sans text-[11.5px] leading-[1.45] text-ink-muted'
const choiceClass = (on: boolean) =>
  cn(
    'rounded-[4px] border-[1.5px] font-sans text-[13px] transition-colors',
    on ? 'border-ink bg-paper font-semibold text-ink' : 'border-[#D8D3C9] bg-band text-ink-soft hover:border-ink',
  )
const buttonBase =
  'px-[17px] py-[11px] border-[1.5px] border-ink rounded-[4px] shadow-[0_2px_0_0_theme(colors.lift)] font-sans text-[13px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed'

function Field({ label, extra, htmlFor, children }: { label: string; extra?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-[7px] min-w-0">
      <div className="flex items-center gap-1.5">
        {htmlFor ? (
          <label htmlFor={htmlFor} className={sectionLabel}>{label}</label>
        ) : (
          <span className={sectionLabel}>{label}</span>
        )}
        {extra && <span className="font-mono text-[9px] uppercase tracking-[0.08em] text-ink-muted">{extra}</span>}
      </div>
      {children}
    </div>
  )
}

/**
 * The routine form as a centered modal (Pencil "Routines · A2 · New routine
 * modal (centered)"): what to post on the left, when and from where on the
 * right, and the routine's own sentence in the footer, live as it is filled.
 * Rendered inside the page's DialogContent; the dialog title is `title`.
 */
export function RoutineForm(props: {
  draft: Draft
  setDraft: (d: Draft) => void
  accounts: RoutineAccount[]
  title: string
  saving: boolean
  onSave: () => void
  onCancel: () => void
  locale: string
  workspaceId: string
  t: T
  /** Shown above the form when the plan's routine limit refused a save. */
  notice?: React.ReactNode
  /** The AI chosen on the page (suggestions switcher): it decides how the routine runs. */
  ai?: SetupAi | null
  /** Opened from "Change token": land on the token field. */
  focusTrigger?: boolean
}) {
  const { draft, setDraft, accounts, t } = props
  const [promptCopied, setPromptCopied] = useState(false)
  const focusTrigger = props.focusTrigger && draft.triggerKind === 'claude_routine'
  useEffect(() => {
    if (!focusTrigger) return
    const el = document.getElementById('routine-token')
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
  }, [focusTrigger])
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch })
  const toggle = <K extends 'accountIds' | 'days'>(key: K, value: Draft[K][number]) => {
    const list = draft[key] as (string | number)[]
    set({ [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] } as Partial<Draft>)
  }
  const triggerReady = draft.triggerKind !== 'claude_routine' || (draft.fireUrl.trim() && (draft.token.trim() || draft.tokenLast4))
  const valid =
    draft.name.trim() && draft.brief.trim() && draft.accountIds.length > 0 && (draft.cadenceKind === 'interval' || draft.days.length > 0) && triggerReady
  const tr = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const platformOf = (id: string) => accounts.find((a) => a.id === id)?.platform
  const sentence = routineSentence(
    { cadence: cadenceOf(draft), mode: draft.mode, maxPostsPerRun: draft.maxPostsPerRun, trigger: { kind: draft.triggerKind }, runs: [], accountIds: draft.accountIds },
    { locale: props.locale, t: tr, platformOf },
  )
  const setMax = (n: number) => set({ maxPostsPerRun: Math.max(1, Math.min(MAX_POSTS_PER_RUN, n || 1)) })
  const copyPrompt = async () => {
    await navigator.clipboard.writeText(t('triggerSetup.claudePrompt'))
    setPromptCopied(true)
    setTimeout(() => setPromptCopied(false), 2000)
  }
  const zones = useMemo(() => timezoneOptions(), [])
  const pairs: RoutineAccount[][] = []
  for (let i = 0; i < accounts.length; i += 2) pairs.push(accounts.slice(i, i + 2))

  return (
    <form
      className="flex flex-col min-w-0 max-h-[calc(100vh-2rem)]"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid && !props.saving) props.onSave()
      }}
    >
      <div className="flex items-start justify-between gap-5 px-6 py-[19px] border-b-[1.5px] border-ink shrink-0">
        <div className="flex flex-col items-start gap-[7px]">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">{t('form.eyebrow')}</span>
          <DialogTitle className="font-ibm-plex text-[21px] font-bold leading-none text-ink">{props.title}</DialogTitle>
          <DialogDescription className="sr-only">{t('form.description')}</DialogDescription>
        </div>
        <button
          type="button"
          onClick={props.onCancel}
          aria-label={t('form.cancel')}
          className="flex items-center justify-center w-8 h-8 shrink-0 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors"
        >
          <X className="w-[15px] h-[15px]" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {props.notice && <div className="px-6 pt-5">{props.notice}</div>}
        <div className="grid md:grid-cols-2">
          <div className="flex flex-col gap-5 p-6 min-w-0">
            <Field label={t('form.name')} htmlFor="routine-name">
              <input id="routine-name" className={fieldClass} value={draft.name} maxLength={MAX_ROUTINE_NAME} placeholder={t('form.namePlaceholder')} onChange={(e) => set({ name: e.target.value })} />
            </Field>

            <Field label={t('form.brief')} htmlFor="routine-brief">
              <textarea
                id="routine-brief"
                rows={4}
                className={cn(fieldClass, 'resize-none leading-[1.45]')}
                value={draft.brief}
                maxLength={MAX_ROUTINE_BRIEF}
                placeholder={t('form.briefPlaceholder')}
                onChange={(e) => set({ brief: e.target.value })}
              />
              <span className={hintClass}>{t('form.briefHint')}</span>
            </Field>

            <Field label={t('form.accounts')} extra={accounts.length ? t('form.accountsCount', { selected: draft.accountIds.length, total: accounts.length }) : undefined}>
              {accounts.length === 0 ? (
                <Link href={`/workspace/${props.workspaceId}/connections`} className="font-sans text-[12.5px] text-flame hover:underline">
                  {t('form.noAccounts')}
                </Link>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    {pairs.map((pair) => (
                      <div key={pair[0].id} className="grid grid-cols-2 gap-2">
                        {pair.map((a) => {
                          const on = draft.accountIds.includes(a.id)
                          const logo = getPlatformLogo(a.platform)
                          return (
                            <button
                              key={a.id}
                              type="button"
                              aria-pressed={on}
                              onClick={() => toggle('accountIds', a.id)}
                              title={a.label}
                              className={cn('flex items-center gap-2 px-2.5 py-2 min-w-0', choiceClass(on), !on && 'font-normal')}
                            >
                              {logo && <Image src={logo} alt="" width={16} height={16} className="shrink-0" />}
                              <span className="truncate text-[12.5px]">{a.label}</span>
                              <span className="ml-auto shrink-0">
                                {on ? <Check className="w-[13px] h-[13px] text-flame" /> : <Plus className="w-[13px] h-[13px] text-[#8C857D]" />}
                              </span>
                            </button>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <span className={hintClass}>{t('form.accountsHint')}</span>
                </>
              )}
            </Field>

            <div className="flex flex-wrap items-start gap-3">
              <div className="flex-1 min-w-[220px]">
                <Field label={t('form.mode')}>
                  <div role="radiogroup" className="flex gap-[3px] p-[3px] bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px]">
                    {ROUTINE_MODES.map((m) => (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={draft.mode === m}
                        onClick={() => set({ mode: m })}
                        className={cn(
                          'flex-1 py-2 rounded-[3px] font-sans text-[13px] transition-colors',
                          draft.mode === m ? 'bg-paper border-[1.5px] border-ink font-semibold text-ink' : 'border-[1.5px] border-transparent text-ink-soft hover:text-ink',
                        )}
                      >
                        {t(`form.modeShort.${m}`)}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
              <Field label={t('form.maxPosts')} htmlFor="routine-max">
                <div className="flex items-center w-fit bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px]">
                  <button type="button" aria-label="−" onClick={() => setMax(draft.maxPostsPerRun - 1)} className="flex items-center justify-center w-9 h-9 text-[#8C857D] hover:text-ink">
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    id="routine-max"
                    type="number"
                    min={1}
                    max={MAX_POSTS_PER_RUN}
                    value={draft.maxPostsPerRun}
                    onChange={(e) => setMax(Number(e.target.value))}
                    className="w-11 h-9 text-center bg-transparent border-x-[1.5px] border-[#D8D3C9] font-sans text-[14px] font-semibold text-ink focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <button type="button" aria-label="+" onClick={() => setMax(draft.maxPostsPerRun + 1)} className="flex items-center justify-center w-9 h-9 text-[#8C857D] hover:text-ink">
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </Field>
              <span className={cn(hintClass, 'basis-full')}>{t(`modeHints.${draft.mode}`)}</span>
            </div>
          </div>

          <div className="flex flex-col gap-5 p-6 min-w-0 bg-band border-t md:border-t-0 md:border-l border-rule">
            <Field label={t('form.cadence')}>
              <div className="flex gap-[3px] p-[3px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px]">
                {(['weekly', 'interval'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={draft.cadenceKind === k}
                    onClick={() => set({ cadenceKind: k })}
                    className={cn(
                      'flex-1 py-2 rounded-[3px] font-sans text-[13px] transition-colors',
                      draft.cadenceKind === k ? 'bg-band border-[1.5px] border-ink font-semibold text-ink' : 'border-[1.5px] border-transparent text-ink-soft hover:text-ink',
                    )}
                  >
                    {t(`form.${k}`)}
                  </button>
                ))}
              </div>
              {draft.cadenceKind === 'weekly' ? (
                <div className="grid grid-cols-7 gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                    const on = draft.days.includes(d)
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        aria-label={weekdayName(d, props.locale)}
                        onClick={() => toggle('days', d)}
                        className={cn(
                          'h-[34px] rounded-[4px] border-[1.5px] font-sans text-[12.5px] font-semibold transition-colors',
                          on ? 'bg-ink border-ink text-white' : 'bg-paper border-[#D8D3C9] text-ink-soft hover:border-ink',
                        )}
                      >
                        {weekdayName(d, props.locale, 'short').slice(0, 2)}
                      </button>
                    )
                  })}
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <label htmlFor="routine-every" className="font-sans text-[12.5px] text-ink-soft">{t('form.everyDaysLabel')}</label>
                  <input
                    id="routine-every"
                    type="number"
                    min={1}
                    max={MAX_INTERVAL_DAYS}
                    className={cn(fieldClass, 'w-20')}
                    value={draft.everyDays}
                    onChange={(e) => set({ everyDays: Math.max(1, Math.min(MAX_INTERVAL_DAYS, Number(e.target.value) || 1)) })}
                  />
                </div>
              )}
            </Field>

            <div className="grid grid-cols-[120px_minmax(0,1fr)] gap-3">
              <Field label={t('form.time')}>
                {/* The composer's clock, so a routine's time is picked the way a post's is. */}
                <TimeField value={draft.time} onChange={(time) => set({ time })} className="w-full flex-none py-[11px]" />
              </Field>
              <Field label={t('form.timezone')} htmlFor="routine-tz">
                <div className="relative">
                  <select
                    id="routine-tz"
                    value={draft.timezone}
                    onChange={(e) => set({ timezone: e.target.value })}
                    className={cn(fieldClass, 'appearance-none pr-9 truncate')}
                  >
                    {/* A saved zone the runtime cannot enumerate still shows as itself. */}
                    {!zones.some((z) => z.id === draft.timezone) && <option value={draft.timezone}>{zoneLabel(draft.timezone)}</option>}
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#8C857D]" />
                </div>
              </Field>
            </div>

            <Field label={t('howItRuns.label')}>
              <HowItRuns
                draft={draft}
                set={set}
                ai={props.ai ?? null}
                t={t}
                promptCopied={promptCopied}
                onCopyPrompt={copyPrompt}
              />
            </Field>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-[15px] bg-band border-t-[1.5px] border-ink shrink-0">
        <p className="flex items-start gap-2 flex-1 min-w-[240px] font-sans text-[13px] leading-[1.45] text-ink" aria-live="polite">
          <Sparkles className="w-[15px] h-[15px] mt-[2px] shrink-0 text-flame" />
          <span>{sentence}</span>
        </p>
        <div className="flex items-center gap-2.5">
          <button type="button" onClick={props.onCancel} disabled={props.saving} className={cn(buttonBase, 'bg-paper text-ink hover:bg-band')}>
            {t('form.cancel')}
          </button>
          <button type="submit" disabled={!valid || props.saving} className={cn(buttonBase, 'flex items-center gap-2 bg-flame text-white px-[18px]')}>
            {props.saving ? t('form.saving') : t('form.save')}
            {props.saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          </button>
        </div>
      </div>
    </form>
  )
}

/** The trigger the chosen AI can be started with, or `own_scheduler` when it has none. */
function antworkTriggerFor(ai: SetupAi | null): RoutineTriggerKind | null {
  const tab = setupTabFor(ai?.id)
  if (!ai) return null
  if (tab === 'claude' || tab === 'claudecode') return 'claude_routine'
  if (tab === 'chatgpt') return 'chatgpt_events'
  return null
}

/**
 * "How it runs" in the routine form (Pencil Y4qj3o): one card, chosen by the AI,
 * instead of four radio options. Claude (a Claude routine's API trigger) and
 * ChatGPT (event-triggered tasks) are started by Antwork; every other AI runs
 * the routine on its own schedule. The other way and webhook stay one click away.
 */
function HowItRuns(props: {
  draft: Draft
  set: (patch: Partial<Draft>) => void
  ai: SetupAi | null
  t: T
  promptCopied: boolean
  onCopyPrompt: () => void
}) {
  const { draft, set, ai, t } = props
  const kind = draft.triggerKind
  const antwork = antworkTriggerFor(ai)
  const aiName = ai?.name ?? t('howItRuns.yourAi')
  const aiLower = ai?.name ?? t('howItRuns.yourAiLower')
  const badge = (logo: string | null, invert?: boolean) => (
    <span className="flex items-center justify-center w-[38px] h-[38px] shrink-0 bg-paper border border-rule rounded-[8px]">
      {logo ? <AiLogo ai={{ logo, invert }} size={22} /> : <Bot className="w-5 h-5 text-[#8C857D]" />}
    </span>
  )
  const linkClass = 'flex items-center gap-1.5 font-sans text-[12px] text-ink-soft underline underline-offset-2 hover:text-ink'
  const links = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5">
      {kind !== 'own_scheduler' && kind !== 'webhook' && (
        <button type="button" className={linkClass} onClick={() => set({ triggerKind: 'own_scheduler' })}>
          <Repeat className="w-3 h-3" aria-hidden />
          {t('howItRuns.useOwn', { ai: aiLower })}
        </button>
      )}
      {kind === 'own_scheduler' && antwork && (
        <button type="button" className={linkClass} onClick={() => set({ triggerKind: antwork })}>
          <Zap className="w-3 h-3" aria-hidden />
          {t('howItRuns.useAntwork')}
        </button>
      )}
      {kind === 'webhook' ? (
        <button type="button" className={linkClass} onClick={() => set({ triggerKind: antwork ?? 'own_scheduler' })}>
          <Repeat className="w-3 h-3" aria-hidden />
          {t('howItRuns.backToAi', { ai: aiLower })}
        </button>
      ) : (
        <button type="button" className={linkClass} onClick={() => set({ triggerKind: 'webhook' })}>
          <Webhook className="w-3 h-3" aria-hidden />
          {t('howItRuns.advancedWebhook')}
        </button>
      )}
    </div>
  )

  if (kind === 'claude_routine' || kind === 'chatgpt_events') {
    const claude = kind === 'claude_routine'
    const name = claude ? (ai && antwork === 'claude_routine' ? ai.name : 'Claude') : 'ChatGPT'
    const logo = claude ? (ai && antwork === 'claude_routine' ? ai.logo : '/claude-logo.png') : '/mcp-clients/chatgpt-logo.png'
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-3 p-4 rounded-[8px] bg-[#FFF1E8] border-[1.5px] border-flame">
          <div className="flex items-center gap-3">
            {badge(logo)}
            <div className="flex flex-col gap-0.5 min-w-0">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-sans text-[14.5px] font-bold text-ink">{t('howItRuns.startsTitle', { ai: name })}</span>
                <span className="flex items-center gap-1 px-2 py-[1px] rounded-full bg-paper font-sans text-[10.5px] font-semibold text-[#1F7A3D]">
                  <ShieldCheck className="w-[11px] h-[11px]" aria-hidden />
                  {t('howItRuns.mostReliable')}
                </span>
              </span>
              <span className="font-sans text-[12.5px] leading-[1.4] text-ink-soft">
                {claude ? t('howItRuns.startsSub', { ai: name }) : t('howItRuns.chatgptSub')}
              </span>
            </div>
          </div>
          {claude && (
            <>
              <div className="flex items-center gap-2.5 px-3 py-2.5 bg-paper rounded-[6px]">
                <span className="flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-full bg-ink font-sans text-[11px] font-bold text-white">1</span>
                <span className="flex-1 font-sans text-[12.5px] leading-[1.4] text-ink">{t('howItRuns.claudeStep1')}</span>
                <button type="button" onClick={props.onCopyPrompt} className="flex items-center gap-1 shrink-0 font-sans text-[12px] font-semibold text-flame hover:underline">
                  {props.promptCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {props.promptCopied ? t('setup.copied') : t('howItRuns.promptLink')}
                </button>
              </div>
              <div className="flex flex-col gap-2">
                <span className="flex items-center gap-2.5 font-sans text-[12.5px] text-ink">
                  <span className="flex items-center justify-center w-[22px] h-[22px] shrink-0 rounded-full bg-flame font-sans text-[11px] font-bold text-white">2</span>
                  {t('howItRuns.claudeStep2')}
                </span>
                <label htmlFor="routine-fire-url" className="sr-only">{t('triggers.fireUrl')}</label>
                <input
                  id="routine-fire-url"
                  className={cn(fieldClass, 'py-2 font-mono text-[11.5px]')}
                  value={draft.fireUrl}
                  placeholder={`${t('triggers.fireUrl')} · ${t('triggers.fireUrlPlaceholder')}`}
                  onChange={(e) => set({ fireUrl: e.target.value })}
                />
                <label htmlFor="routine-token" className="sr-only">{t('triggers.token')}</label>
                <div className="relative">
                  <input
                    id="routine-token"
                    type="password"
                    autoComplete="off"
                    className={cn(fieldClass, 'py-2 pr-8 font-mono text-[11.5px]')}
                    value={draft.token}
                    placeholder={`${t('triggers.token')} · ${t('triggers.tokenPlaceholder')}`}
                    onChange={(e) => set({ token: e.target.value })}
                  />
                  <Lock className="absolute right-2.5 top-1/2 -translate-y-1/2 w-[13px] h-[13px] text-[#8C857D]" />
                </div>
                {draft.tokenLast4 && !draft.token && (
                  <span className={hintClass}>{t('triggers.tokenKept', { last4: draft.tokenLast4 })}</span>
                )}
              </div>
            </>
          )}
          <Link href={`/docs/autopilot#${claude ? 'claude' : 'chatgpt'}`} className="flex items-center gap-1.5 font-sans text-[12px] font-semibold text-flame hover:underline w-fit">
            <BookOpen className="w-3 h-3" aria-hidden />
            {t('setup.docsLink')} →
          </Link>
        </div>
        {links}
      </div>
    )
  }

  if (kind === 'webhook') {
    return (
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-3 p-4 rounded-[8px] bg-paper border-[1.5px] border-ink">
          <span className="flex items-center justify-center w-[38px] h-[38px] shrink-0 bg-band border border-rule rounded-[8px]">
            <Webhook className="w-5 h-5 text-ink-soft" aria-hidden />
          </span>
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-sans text-[14.5px] font-bold text-ink">{t('howItRuns.webhookTitle')}</span>
            <span className="font-sans text-[12.5px] leading-[1.4] text-ink-soft">{t('triggers.hints.webhook')}</span>
          </div>
        </div>
        {links}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-col gap-3 p-4 rounded-[8px] bg-band border-[1.5px] border-ink">
        <div className="flex items-center gap-3">
          {badge(ai?.logo ?? null, ai?.invert)}
          <div className="flex flex-col gap-0.5 min-w-0">
            <span className="font-sans text-[14.5px] font-bold text-ink">{t('howItRuns.ownTitle', { ai: aiName })}</span>
            <span className="font-sans text-[12.5px] leading-[1.4] text-ink-soft">
              {ai && !antwork ? t('howItRuns.ownSubForced', { ai: ai.name }) : t('howItRuns.ownSub')}
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-2 px-3 py-2.5 bg-paper rounded-[6px]">
          <span className="flex items-center gap-2 font-sans text-[12.5px] leading-[1.4] text-ink">
            <MousePointerClick className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" aria-hidden />
            {t('howItRuns.ownNext1', { ai: aiLower })}
          </span>
          <span className="flex items-center gap-2 font-sans text-[12.5px] leading-[1.4] text-ink">
            <BellRing className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" aria-hidden />
            {t('howItRuns.ownNext2')}
          </span>
        </div>
      </div>
      <span className={hintClass}>{t('howItRuns.nothingElse')}</span>
      {links}
    </div>
  )
}

type SetupTabId = 'claude' | 'claudecode' | 'chatgpt' | 'grok' | 'codex' | 'other'

/** The AI a routine is being set up for (`SuggestedAi`), when the page knows it. */
export type SetupAi = { id: string; name: string; logo: string; invert?: boolean }

const SETUP_TABS: { id: SetupTabId; logo: string | null; docs: string }[] = [
  { id: 'claude', logo: '/claude-logo.png', docs: 'claude' },
  { id: 'claudecode', logo: '/claude-code-bot-icon.png', docs: 'codex' },
  { id: 'chatgpt', logo: '/mcp-clients/chatgpt-logo.png', docs: 'chatgpt' },
  { id: 'grok', logo: '/mcp-clients/grok-logo.png', docs: 'grok' },
  { id: 'codex', logo: '/mcp-clients/codex-logo.png', docs: 'codex' },
  { id: 'other', logo: null, docs: '' },
]

/** The tab for an MCP client id (`mcp-install.ts`); any other AI gets "Other", under its own name. */
export function setupTabFor(aiId: string | null | undefined): SetupTabId {
  switch (aiId) {
    case 'claude-desktop':
    case 'claude-duet':
      return 'claude'
    case 'claude-code':
      return 'claudecode'
    case 'chatgpt':
    case 'openai-dots':
      return 'chatgpt'
    case 'grok':
    case 'grok-bot':
      return 'grok'
    case 'codex':
      return 'codex'
    case null:
    case undefined:
      return 'claude'
    default:
      return 'other'
  }
}

/**
 * "Set it up in your AI" (Pencil EdZL5): a tab per AI with its logo, opened on
 * the AI the user chose in the suggestions switcher (`ai`), and the setup as
 * four numbered steps: where to create the task, the connector, the schedule,
 * the prompt to paste.
 */
export function SetupPanel({ routine, cadence, t, ai }: { routine: PublicRoutine; cadence: string; t: T; ai?: SetupAi | null }) {
  const [tab, setTab] = useState<SetupTabId>(() => setupTabFor(ai?.id))
  const [copied, setCopied] = useState(false)
  const prompt = t('setup.promptText', { name: routine.name, id: routine.id })
  const copy = async () => {
    await navigator.clipboard.writeText(prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  // "Other" carries the chosen AI's own name and logo when it has no tab of its own.
  const otherAi = ai && setupTabFor(ai.id) === 'other' ? ai : null
  const tabLabel = (id: SetupTabId) => (id === 'other' && otherAi ? otherAi.name : t(`setup.tabs.${id}`))
  const connectorKey = tab === 'chatgpt' || tab === 'grok' || tab === 'codex' ? tab : 'default'
  const docs = SETUP_TABS.find((x) => x.id === tab)?.docs ?? ''
  const steps: React.ReactNode[] = [
    tab === 'other' ? t('setup.where.other', { ai: otherAi?.name ?? t('setup.yourAi') }) : t(`setup.where.${tab}`),
    t(`setup.connector.${connectorKey}`),
    <span key="when" className="flex flex-wrap items-center gap-1.5">
      {t('setup.scheduleStep')}
      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-band font-sans text-[12px] text-ink">
        <AlarmClock className="w-3 h-3 text-[#8C857D]" aria-hidden />
        {cadence}
      </span>
      <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-band font-sans text-[12px] text-ink">
        <Globe className="w-3 h-3 text-[#8C857D]" aria-hidden />
        {routine.cadence.timezone}
      </span>
    </span>,
    t('setup.pasteStep'),
  ]
  return (
    <section className="flex flex-col gap-4" aria-label={t('setup.title')}>
      <div className="flex flex-col gap-1">
        <h3 className="font-ibm-plex text-[16px] font-bold text-ink">{t('setup.title')}</h3>
        <p className="font-sans text-[13.5px] leading-[1.45] text-ink-soft">{t('setup.lead')}</p>
      </div>

      <div role="tablist" className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-[3px] bg-band border border-[#D8D3C9] rounded-[6px]">
        {SETUP_TABS.map((x) => {
          const on = tab === x.id
          const logo = x.id === 'other' && otherAi ? otherAi.logo : x.logo
          return (
            <button
              key={x.id}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setTab(x.id)}
              className={cn(
                'flex items-center justify-center gap-1.5 px-1.5 py-2 rounded-[4px] font-sans text-[12.5px] min-w-0 transition-colors',
                on ? 'bg-paper border-[1.5px] border-ink font-semibold text-ink' : 'border-[1.5px] border-transparent text-ink-soft hover:text-ink',
              )}
            >
              {logo ? (
                <AiLogo ai={{ logo, invert: x.id === 'other' ? otherAi?.invert : false }} size={16} />
              ) : (
                <Bot className="w-4 h-4 shrink-0 text-[#8C857D]" aria-hidden />
              )}
              <span className="truncate">{tabLabel(x.id)}</span>
            </button>
          )
        })}
      </div>

      <ol className="flex flex-col gap-3">
        {steps.map((step, i) => (
          <li key={i} className="flex items-center gap-3">
            <span
              className={cn(
                'flex items-center justify-center w-6 h-6 shrink-0 rounded-full font-sans text-[12px] font-bold text-white',
                i === steps.length - 1 ? 'bg-flame' : 'bg-ink',
              )}
            >
              {i + 1}
            </span>
            <span className="font-sans text-[14px] leading-[1.45] text-ink min-w-0">{step}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-col border border-[#D8D3C9] rounded-[6px] overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-3 py-2 bg-band border-b border-rule">
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">{t('setup.prompt')}</span>
          <button
            type="button"
            onClick={copy}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-flame font-sans text-[12.5px] font-semibold text-white hover:bg-[#FF8A4C] transition-colors"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t('setup.copied') : t('setup.copy')}
          </button>
        </div>
        <code className="px-3.5 py-3 bg-paper font-mono text-[12px] leading-[1.55] text-ink whitespace-pre-wrap break-words">{prompt}</code>
      </div>

      <Link href={`/docs/autopilot${docs ? `#${docs}` : ''}`} className="flex items-center gap-1.5 font-sans text-[13px] font-semibold text-flame hover:underline w-fit">
        <BookOpen className="w-3.5 h-3.5" aria-hidden />
        {t('setup.docsLink')} →
      </Link>
    </section>
  )
}

export function RunsPanel({ routine, fmt, t }: { routine: PublicRoutine; fmt: (iso: string | null) => string; t: T }) {
  return (
    <Panel>
      <PanelHeader title={t('runs.title')} count={routine.runs.length || undefined} />
      <div className="flex flex-col divide-y divide-rule">
        {routine.runs.length === 0 && <p className="p-4 font-sans text-[12.5px] text-ink-muted">{t('runs.empty')}</p>}
        {routine.runs.map((run) => (
          <div key={run.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5">
            <span className={cn(mono, RUN_TONE[run.outcome])}>{runLabel(run, t)}</span>
            <span className="font-sans text-[12.5px] text-ink">{fmt(run.startedAt ?? run.firedAt ?? run.dueAt)}</span>
            {(run.outcome === 'fire_failed' || run.outcome === 'no_callback' || (run.outcome === 'missed' && run.fireError)) && (
              <span className="font-sans text-[12px] text-[#B4471B]">{failureReason(run, t)}</span>
            )}
            {run.sessionUrl && (
              <a href={run.sessionUrl} target="_blank" rel="noreferrer" className="font-sans text-[12px] font-semibold text-flame hover:underline">
                {t('runsExtra.watch')}
              </a>
            )}
            {run.outcome === 'ran' && (
              <span className="font-sans text-[12px] text-ink-soft">
                {t('runs.posts', { count: run.posts })}
                {run.scheduled > 0 && ` · ${t('runs.scheduled', { count: run.scheduled })}`}
                {run.published > 0 && ` · ${t('runs.published', { count: run.published })}`}
                {run.client && ` · ${t('runs.via', { client: clientLabel(run.client) })}`}
              </span>
            )}
          </div>
        ))}
      </div>
    </Panel>
  )
}

const RUN_TONE: Record<PublicRoutineRun['outcome'], string> = {
  ran: 'text-[#2F7D4F]',
  fired: 'text-[#2F7D4F]',
  firing: 'text-ink-muted',
  missed: 'text-[#B4471B]',
  fire_failed: 'text-[#B4471B]',
  no_callback: 'text-[#B4471B]',
}

function runLabel(run: PublicRoutineRun, t: T): string {
  if (run.outcome === 'ran') return run.dueAt ? t('runs.ran') : t('runs.offSchedule')
  if (run.outcome === 'missed') return t('runs.missed')
  return t(`runsExtra.${run.outcome}`)
}

const KNOWN_REASONS = new Set([
  'token_invalid',
  'routine_paused_or_bad_request',
  'no_access',
  'routine_not_found',
  'no_subscriptions',
  'no_endpoints',
  'delivery_failed',
  'expired',
  'gave_up',
  'not_sent',
])

function failureReason(run: PublicRoutineRun, t: T): string {
  if (run.outcome === 'no_callback') return t('runsExtra.reasons.no_callback')
  return t(`runsExtra.reasons.${run.fireError && KNOWN_REASONS.has(run.fireError) ? run.fireError : 'other'}`)
}

/** For a routine Antwork starts: what happens at each run time, and what (if anything) to set up on the AI side. */
export function TriggerSetupPanel({ routine, t, onEditTrigger }: { routine: PublicRoutine; t: T; onEditTrigger: () => void }) {
  const [copied, setCopied] = useState(false)
  const kind = routine.trigger.kind as Exclude<RoutineTriggerKind, 'own_scheduler'>
  // A Claude routine treats the text Antwork sends as data, so its own prompt has to say to follow it.
  const prompt =
    kind === 'chatgpt_events'
      ? t('triggerSetup.chatgptPrompt', { id: routine.id })
      : kind === 'claude_routine'
        ? t('triggerSetup.claudePrompt')
        : null
  const copy = async () => {
    if (!prompt) return
    await navigator.clipboard.writeText(prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <Panel>
      <PanelHeader title={t('triggerSetup.title')} />
      <div className="flex flex-col gap-3 p-4">
        <p className="font-sans text-[13px] leading-[1.55] text-ink">{t(`triggerSetup.${kind}`)}</p>
        <Link
          href={`/docs/autopilot#${kind === 'claude_routine' ? 'claude' : kind === 'chatgpt_events' ? 'chatgpt' : 'webhook'}`}
          className="font-sans text-[12px] font-semibold text-flame hover:underline w-fit"
        >
          {t('setup.docsLink')} →
        </Link>
        {kind === 'claude_routine' && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {routine.trigger.tokenLast4 && (
              <span className="font-sans text-[12px] text-ink-muted">{t('triggerSetup.tokenSaved', { last4: routine.trigger.tokenLast4 })}</span>
            )}
            <button type="button" onClick={onEditTrigger} className="font-sans text-[12px] font-semibold text-flame hover:underline">
              {t('triggerSetup.changeToken')}
            </button>
          </div>
        )}
        {prompt && (
          <div className="flex flex-col gap-1.5">
            <code className={readoutClass('bg-paper font-mono text-[12px] leading-[1.55] whitespace-pre-wrap break-words')}>{prompt}</code>
            <div>
              <RaisedButton onClick={copy} variant="primary" className="gap-2">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? t('triggerSetup.copied') : t('triggerSetup.copy')}
              </RaisedButton>
            </div>
          </div>
        )}
      </div>
    </Panel>
  )
}
