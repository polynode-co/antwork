'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Check, Copy } from 'lucide-react'
import { segmentClass } from '@/components/ui/app-page'
import { Panel, PanelHeader, inputClass, labelClass, readoutClass } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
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
import { ROUTINE_TRIGGER_KINDS, type RoutineTriggerKind } from '@/lib/routines/trigger'
import { clientLabel, weekdayName } from './routine-sentence'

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

type SetupTab = 'claude' | 'chatgpt' | 'grok' | 'codex'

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

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[160px_minmax(0,1fr)]">
      <span className={labelClass}>{label}</span>
      <span className="font-sans text-[13px] text-ink">{children}</span>
    </div>
  )
}

export function RoutineForm(props: {
  draft: Draft
  setDraft: (d: Draft) => void
  accounts: { id: string; label: string }[]
  title: string
  saving: boolean
  onSave: () => void
  onCancel?: () => void
  locale: string
  workspaceId: string
  t: T
  /** Opened from "Change token": land on the token field. */
  focusTrigger?: boolean
}) {
  const { draft, setDraft, accounts, t } = props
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

  return (
    <Panel className="self-start">
      {/* Closed by the side panel's own X; Cancel stays at the bottom. */}
      <PanelHeader title={props.title} />
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="routine-name" className={labelClass}>{t('form.name')}</label>
          <input id="routine-name" className={inputClass} value={draft.name} maxLength={MAX_ROUTINE_NAME} placeholder={t('form.namePlaceholder')} onChange={(e) => set({ name: e.target.value })} />
        </div>

        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>{t('form.accounts')}</span>
          {accounts.length === 0 ? (
            <Link href={`/workspace/${props.workspaceId}/connections`} className="font-sans text-[12.5px] text-flame hover:underline">
              {t('form.noAccounts')}
            </Link>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {accounts.map((a) => (
                <button key={a.id} type="button" onClick={() => toggle('accountIds', a.id)} className={segmentClass(draft.accountIds.includes(a.id))}>
                  {a.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>{t('form.cadence')}</span>
          <div className="flex gap-1.5">
            {(['weekly', 'interval'] as const).map((k) => (
              <button key={k} type="button" onClick={() => set({ cadenceKind: k })} className={segmentClass(draft.cadenceKind === k)}>
                {t(`form.${k}`)}
              </button>
            ))}
          </div>
          {draft.cadenceKind === 'weekly' ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <button key={d} type="button" onClick={() => toggle('days', d)} className={segmentClass(draft.days.includes(d))}>
                  {weekdayName(d, props.locale, 'short')}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-2 pt-1">
              <label htmlFor="routine-every" className="font-sans text-[12.5px] text-ink-soft">{t('form.everyDaysLabel')}</label>
              <input
                id="routine-every"
                type="number"
                min={1}
                max={MAX_INTERVAL_DAYS}
                className={cn(inputClass, 'w-20')}
                value={draft.everyDays}
                onChange={(e) => set({ everyDays: Math.max(1, Math.min(MAX_INTERVAL_DAYS, Number(e.target.value) || 1)) })}
              />
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2 pt-1">
            <div className="flex flex-col gap-1">
              <label htmlFor="routine-time" className="font-sans text-[12px] text-ink-soft">{t('form.time')}</label>
              <input id="routine-time" type="time" className={inputClass} value={draft.time} onChange={(e) => set({ time: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="routine-tz" className="font-sans text-[12px] text-ink-soft">{t('form.timezone')}</label>
              <input id="routine-tz" className={inputClass} value={draft.timezone} onChange={(e) => set({ timezone: e.target.value })} />
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="routine-brief" className={labelClass}>{t('form.brief')}</label>
          <textarea
            id="routine-brief"
            rows={5}
            className={inputClass}
            value={draft.brief}
            maxLength={MAX_ROUTINE_BRIEF}
            placeholder={t('form.briefPlaceholder')}
            onChange={(e) => set({ brief: e.target.value })}
          />
          <span className="font-sans text-[11.5px] text-ink-muted">{t('form.briefHint')}</span>
        </div>

        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>{t('triggers.label')}</span>
          <div className="flex flex-col gap-1.5">
            {ROUTINE_TRIGGER_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => set({ triggerKind: k })}
                className={cn(
                  'text-left px-3 py-2 rounded-[4px] border transition-colors',
                  draft.triggerKind === k ? 'border-ink bg-band' : 'border-rule hover:border-ink',
                )}
              >
                <span className="block font-sans text-[13px] font-semibold text-ink">{t(`triggers.${k}`)}</span>
                <span className="block font-sans text-[11.5px] text-ink-muted">{t(`triggers.hints.${k}`)}</span>
              </button>
            ))}
          </div>
          {draft.triggerKind === 'claude_routine' && (
            <div className="flex flex-col gap-2 pt-1">
              <p className="font-sans text-[12px] leading-[1.55] text-ink-soft">{t('triggers.claudeSteps')}</p>
              <Link href="/docs/autopilot#claude" className="font-sans text-[12px] font-semibold text-flame hover:underline w-fit">
                {t('setup.docsLink')} →
              </Link>
              <label htmlFor="routine-fire-url" className="font-sans text-[12px] text-ink-soft">{t('triggers.fireUrl')}</label>
              <input id="routine-fire-url" className={inputClass} value={draft.fireUrl} placeholder={t('triggers.fireUrlPlaceholder')} onChange={(e) => set({ fireUrl: e.target.value })} />
              <label htmlFor="routine-token" className="font-sans text-[12px] text-ink-soft">{t('triggers.token')}</label>
              <input
                id="routine-token"
                type="password"
                autoComplete="off"
                className={inputClass}
                value={draft.token}
                placeholder={t('triggers.tokenPlaceholder')}
                onChange={(e) => set({ token: e.target.value })}
              />
              {draft.tokenLast4 && !draft.token && (
                <span className="font-sans text-[11.5px] text-ink-muted">{t('triggers.tokenKept', { last4: draft.tokenLast4 })}</span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>{t('form.mode')}</span>
          <div className="flex flex-col gap-1.5">
            {ROUTINE_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => set({ mode: m })}
                className={cn(
                  'text-left px-3 py-2 rounded-[4px] border transition-colors',
                  draft.mode === m ? 'border-ink bg-band' : 'border-rule hover:border-ink',
                )}
              >
                <span className="block font-sans text-[13px] font-semibold text-ink">{t(`modes.${m}`)}</span>
                <span className="block font-sans text-[11.5px] text-ink-muted">{t(`modeHints.${m}`)}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="routine-max" className={labelClass}>{t('form.maxPosts')}</label>
          <input
            id="routine-max"
            type="number"
            min={1}
            max={MAX_POSTS_PER_RUN}
            className={cn(inputClass, 'w-20')}
            value={draft.maxPostsPerRun}
            onChange={(e) => set({ maxPostsPerRun: Math.max(1, Math.min(MAX_POSTS_PER_RUN, Number(e.target.value) || 1)) })}
          />
        </div>

        <div className="flex justify-end gap-2">
          {props.onCancel && (
            <button onClick={props.onCancel} className={segmentClass(false)}>{t('form.cancel')}</button>
          )}
          <RaisedButton variant="primary" onClick={props.onSave} disabled={!valid || props.saving} className="px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold">
            {props.saving ? t('form.saving') : t('form.save')}
          </RaisedButton>
        </div>
      </div>
    </Panel>
  )
}

export function SetupPanel({ routine, cadence, t }: { routine: PublicRoutine; cadence: string; t: T }) {
  const [tab, setTab] = useState<SetupTab>('claude')
  const [copied, setCopied] = useState(false)
  const prompt = t('setup.promptText', { name: routine.name, id: routine.id })
  const copy = async () => {
    await navigator.clipboard.writeText(prompt)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <Panel>
      <PanelHeader title={t('setup.title')} />
      <div className="flex flex-col gap-3 p-4">
        <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">{t('setup.body')}</p>
        <div className="flex gap-1.5">
          {(['claude', 'chatgpt', 'grok', 'codex'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={segmentClass(tab === k)}>
              {t(`setup.tabs.${k}`)}
            </button>
          ))}
        </div>
        <p className="font-sans text-[13px] leading-[1.55] text-ink">{t(`setup.steps.${tab}`)}</p>
        <Link href={`/docs/autopilot#${tab}`} className="font-sans text-[12px] font-semibold text-flame hover:underline w-fit">
          {t('setup.docsLink')} →
        </Link>
        <Row label={t('setup.schedule')}>{cadence}</Row>
        <div className="flex flex-col gap-1.5">
          <span className={labelClass}>{t('setup.prompt')}</span>
          <code className={readoutClass('bg-paper font-mono text-[12px] leading-[1.55] whitespace-pre-wrap break-words')}>{prompt}</code>
          <div>
            <RaisedButton onClick={copy} variant="primary" className="gap-2">
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              {copied ? t('setup.copied') : t('setup.copy')}
            </RaisedButton>
          </div>
        </div>
      </div>
    </Panel>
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
