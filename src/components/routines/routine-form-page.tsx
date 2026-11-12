'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale } from 'next-intl'
import { useRouter, useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { Bot, CalendarDays, Check, ChevronDown, ChevronRight, Copy, Loader2, Lock, Minus, Plus } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { TimeField } from '@/components/workspace/compose/date-time-picker'
import { cn } from '@/lib/utils'
import { resolveLocalZone, timezoneOptions, zoneLabel } from '@/lib/timezones'
import {
  MAX_INTERVAL_DAYS,
  MAX_POSTS_PER_RUN,
  MAX_ROUTINE_ACCOUNTS,
  MAX_ROUTINE_BRIEF,
  MAX_ROUTINE_NAME,
  ROUTINE_MODES,
} from '@/lib/routines/cadence'
import type { PublicRoutine, PublicRoutineRun } from '@/lib/routines/routines'
import type { RoutineTriggerKind } from '@/lib/routines/trigger'
import { antworkTriggerFor, cadenceOf, draftFrom, setupTabFor, triggerOf, type Draft, type SetupTabId } from './routine-panels'
import { platformName, routineSentence, weekdayName } from './routine-sentence'
import { chatPrompt, dueStamp, upcomingRuns } from './routine-summary'
import { suggestRoutines, type SuggestedAi, type SuggestionKey } from './routine-suggestions'
import { AiLogo, PlatformIcon } from './routine-visuals'
import { useRoutines } from './use-routines'

/**
 * New routine / Edit routine as a page (Pencil D7o5JW): six numbered
 * sections (name, brief, accounts, how often, what each run may do, how it
 * runs) and, on the right, the routine read back as a sentence, its next
 * three runs and the line to say to an AI to save the same routine from a
 * chat. Replaces the old centered modal; every entry point links here.
 *
 * `?suggestion=<key>` fills it from a suggestion, `?ai=<client id>` picks the
 * AI it runs in, `?focus=trigger` (Edit) lands on the Claude token.
 */

type Translate = (key: string, values?: Record<string, string | number>) => string

const FORM_TABS: SetupTabId[] = ['claude', 'chatgpt', 'grok', 'codex', 'other']
const TAB_LOGO: Record<SetupTabId, { logo: string; invert?: boolean } | null> = {
  claude: { logo: '/claude-logo.png' },
  claudecode: { logo: '/claude-code-bot-icon.png' },
  chatgpt: { logo: '/mcp-clients/chatgpt-logo.png', invert: true },
  grok: { logo: '/mcp-clients/grok-logo.png' },
  codex: { logo: '/mcp-clients/codex-logo.png' },
  other: null,
}
/** A client id for each tab, so the setup dialog after saving opens on the same AI. */
const TAB_CLIENT: Partial<Record<SetupTabId, string>> = { claude: 'claude-desktop', chatgpt: 'chatgpt', grok: 'grok', codex: 'codex' }

// Handle-first platforms show `@handle` (two Instagram accounts often share a display name); the rest show the page or profile name.
const HANDLE_PLATFORMS = new Set(['instagram', 'x', 'twitter', 'tiktok', 'threads', 'bluesky', 'mastodon'])

export function accountLabel(a: { platform: string; accountName?: string; accountHandle?: string }): string {
  const handle = (a.accountHandle ?? '').replace(/^@/, '')
  if (handle && HANDLE_PLATFORMS.has(a.platform)) return `@${handle}`
  return a.accountName || handle || platformName(a.platform)
}

const field =
  'w-full bg-white border border-rule-strong rounded-[6px] px-3 py-2 font-sans text-[13.5px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink'
const label = 'font-mono text-[10.5px] uppercase tracking-[0.14em] text-ink-muted'

export function RoutineFormPage({ workspaceId, routineId }: { workspaceId: string; routineId?: string }) {
  const { authLoading, rows, upgradeUrl, setUpgradeUrl, ais, call, t, tr } = useRoutines(workspaceId)
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()
  const params = useSearchParams()
  const router = useRouter()
  const locale = useLocale()
  const zone = useMemo(() => resolveLocalZone(), [])

  const editing = routineId ? rows?.find((r) => r.id === routineId) ?? null : null
  // The form fills itself once (a suggestion needs the accounts), so it waits for both reads.
  const ready = rows !== null && !authLoading && !accountsLoading

  if (!ready) return <BrandedLoading />
  if (routineId && !editing) return <NotFound workspaceId={workspaceId} t={tr} />

  return (
    <RoutineForm
      key={editing?.id ?? 'new'}
      workspaceId={workspaceId}
      routine={editing}
      rows={rows ?? []}
      zone={zone}
      ais={ais}
      aiParam={params.get('ai')}
      suggestion={params.get('suggestion') as SuggestionKey | null}
      focusTrigger={params.get('focus') === 'trigger'}
      accounts={socialAccounts.map((a) => ({ id: a.id, label: accountLabel(a), platform: a.platform as string }))}
      upgradeUrl={upgradeUrl}
      onSave={async (draft, tab) => {
        setUpgradeUrl(null)
        const body = JSON.stringify({
          name: draft.name,
          brief: draft.brief,
          accountIds: draft.accountIds,
          cadence: cadenceOf(draft),
          mode: draft.mode,
          maxPostsPerRun: draft.maxPostsPerRun,
          trigger: triggerOf(draft),
        })
        try {
          const data = editing ? await call(`/${editing.id}`, { method: 'PATCH', body }) : await call('', { method: 'POST', body })
          toast.success(t('saved'))
          const id = (data.routine as PublicRoutine).id
          const client = TAB_CLIENT[tab] ?? (ais.find((a) => setupTabFor(a.id) === tab)?.id ?? null)
          const aiQuery = client ? `&ai=${encodeURIComponent(client)}` : ''
          // A new routine goes straight to its hand-off: it does nothing until the AI side is set up.
          router.push(`/workspace/${workspaceId}/routines/${id}${editing ? '' : `?setup=saved${aiQuery}`}`)
          return true
        } catch (error) {
          // error-reporting: log-only — a refused field or the plan limit, shown as the server worded it.
          toast.error(error instanceof Error ? error.message : t('actionFailed'))
          return false
        }
      }}
      locale={locale}
      t={tr}
    />
  )
}

function NotFound({ workspaceId, t }: { workspaceId: string; t: Translate }) {
  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-7 pt-8 flex flex-col items-start gap-3">
        <h1 className="font-ibm-plex font-light text-[24px] text-ink">{t('detail.notFound.title')}</h1>
        <p className="font-sans text-[13.5px] text-ink-soft">{t('detail.notFound.body')}</p>
        <Link href={`/workspace/${workspaceId}/routines`} className={flatButtonClass()}>
          {t('detail.notFound.back')}
        </Link>
      </div>
    </PageShell>
  )
}

export { NotFound as RoutineNotFound }

function Section(props: { n: number; title: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <section className="grid md:grid-cols-[190px_minmax(0,1fr)] gap-x-6 gap-y-3 py-5 border-t border-rule">
      <div className="flex flex-col gap-1.5">
        {props.htmlFor ? (
          <label htmlFor={props.htmlFor} className={label}>
            {String(props.n).padStart(2, '0')}
            <span className="ml-3">{props.title}</span>
          </label>
        ) : (
          <h2 className={label}>
            {String(props.n).padStart(2, '0')}
            <span className="ml-3">{props.title}</span>
          </h2>
        )}
        {props.hint && <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{props.hint}</p>}
      </div>
      <div className="flex flex-col gap-3 min-w-0">{props.children}</div>
    </section>
  )
}

function RoutineForm(props: {
  workspaceId: string
  routine: PublicRoutine | null
  rows: PublicRoutine[]
  zone: string
  ais: SuggestedAi[]
  aiParam: string | null
  suggestion: SuggestionKey | null
  focusTrigger: boolean
  accounts: { id: string; label: string; platform: string }[]
  upgradeUrl: string | null
  onSave: (draft: Draft, tab: SetupTabId) => Promise<boolean>
  locale: string
  t: Translate
}) {
  const { t, accounts, routine } = props
  const editing = routine !== null

  // The AI tab: a routine Antwork starts names its AI; otherwise the one asked for, or the most recent one connected.
  const initialTab = (): SetupTabId => {
    const kind = routine?.trigger?.kind
    if (kind === 'claude_routine') return 'claude'
    if (kind === 'chatgpt_events') return 'chatgpt'
    const tab = setupTabFor(props.aiParam ?? props.ais[0]?.id ?? null)
    return tab === 'claudecode' ? 'claude' : tab
  }
  const [tab, setTab] = useState<SetupTabId>(initialTab)
  const otherAi = props.ais.find((a) => a.id === props.aiParam && setupTabFor(a.id) === 'other') ?? props.ais.find((a) => setupTabFor(a.id) === 'other') ?? null

  const [draft, setDraft] = useState<Draft>(() => {
    const fresh = draftFrom(routine, props.zone)
    if (routine) return fresh
    const antwork = antworkTriggerFor(initialTab())
    const base: Draft = { ...fresh, triggerKind: antwork ?? 'own_scheduler' }
    if (!props.suggestion) return base
    const s = suggestRoutines({
      accounts: accounts.map((a) => ({ id: a.id, platform: a.platform })),
      nameOf: (key) => t(`suggestions.presets.${key}.name`),
      existingNames: [],
    }).find((x) => x.key === props.suggestion)
    if (!s) return base
    return { ...base, ...s.draft, name: t(`suggestions.presets.${s.key}.name`), brief: t(`suggestions.presets.${s.key}.brief`) }
  })
  const [saving, setSaving] = useState(false)
  // The moment the page opened: the next runs count from it.
  const [now] = useState(() => Date.now())
  const [copied, setCopied] = useState<'prompt' | 'chat' | null>(null)

  useEffect(() => {
    if (!props.focusTrigger || draft.triggerKind !== 'claude_routine') return
    const el = document.getElementById('routine-token')
    el?.scrollIntoView({ block: 'center' })
    el?.focus()
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const toggleAccount = (id: string) =>
    set({ accountIds: draft.accountIds.includes(id) ? draft.accountIds.filter((x) => x !== id) : [...draft.accountIds, id] })
  const toggleDay = (d: number) => set({ days: draft.days.includes(d) ? draft.days.filter((x) => x !== d) : [...draft.days, d] })
  const setMax = (n: number) => set({ maxPostsPerRun: Math.max(1, Math.min(MAX_POSTS_PER_RUN, n || 1)) })

  const pickTab = (next: SetupTabId) => {
    setTab(next)
    if (draft.triggerKind === 'webhook') return
    const antwork = antworkTriggerFor(next)
    // An Antwork start carries over to the AI that has one; an AI without one runs on its own schedule.
    if (!antwork) set({ triggerKind: 'own_scheduler' })
    else if (draft.triggerKind !== 'own_scheduler' || !editing) set({ triggerKind: antwork })
  }

  const aiLabel = tab === 'other' ? otherAi?.name ?? t('howItRuns.yourAi') : t(`setup.tabs.${tab}`)
  const triggerReady = draft.triggerKind !== 'claude_routine' || (draft.fireUrl.trim() && (draft.token.trim() || draft.tokenLast4))
  const valid =
    draft.name.trim() && draft.brief.trim() && draft.accountIds.length > 0 && (draft.cadenceKind === 'interval' || draft.days.length > 0) && triggerReady

  const platformOf = (id: string) => accounts.find((a) => a.id === id)?.platform
  const cadence = cadenceOf(draft)
  // The sentence names the AI picked here, which an unsaved routine has no run to tell.
  const fakeRun = { client: tab === 'other' ? otherAi?.name ?? null : aiLabel } as PublicRoutineRun
  const sentence = routineSentence(
    { cadence, mode: draft.mode, maxPostsPerRun: draft.maxPostsPerRun, trigger: { kind: draft.triggerKind }, runs: [fakeRun], accountIds: draft.accountIds },
    { locale: props.locale, t, platformOf },
  )
  const anchor = routine?.createdAt ? Date.parse(routine.createdAt) : now
  const nextRuns = draft.cadenceKind === 'weekly' && draft.days.length === 0 ? [] : upcomingRuns(cadence, anchor, now)
  const chat = chatPrompt({ ...draft, cadence }, { locale: props.locale, t, platformOf })
  const zones = useMemo(() => timezoneOptions(), [])
  const back = `/workspace/${props.workspaceId}/routines${routine ? `/${routine.id}` : ''}`

  const copy = async (what: 'prompt' | 'chat', text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(what)
      setTimeout(() => setCopied(null), 2000)
    } catch {
      // error-reporting: log-only — a browser that refuses the clipboard; the text is on screen.
    }
  }

  const submit = async () => {
    if (!valid || saving) return
    setSaving(true)
    const ok = await props.onSave(draft, tab)
    if (!ok) setSaving(false)
  }

  const pad = 'px-4 sm:px-6 md:px-7'

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className={cn(pad, 'pt-5 md:pt-6 pb-12')}>
          <nav aria-label={t('detail.breadcrumb')} className="flex items-center gap-2 font-sans text-[13px] text-ink-soft">
            <Link href={`/workspace/${props.workspaceId}/routines`} className="hover:text-ink">
              {t('title')}
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
            {routine && (
              <>
                <Link href={back} className="hover:text-ink truncate max-w-[200px]">
                  {routine.name}
                </Link>
                <ChevronRight className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
              </>
            )}
            <span className="text-ink">{editing ? t('form.editTitle') : t('form.createTitle')}</span>
          </nav>
          <h1 className="mt-3 font-ibm-plex font-light text-[26px] leading-[1.15] tracking-[-0.01em] text-ink">
            {editing ? t('form.editTitle') : t('form.createTitle')}
          </h1>
          <p className="mt-1.5 font-sans text-[13.5px] text-ink-soft">{t('editor.lede')}</p>

          {props.upgradeUrl && (
            <div className="mt-4 flex items-center justify-between gap-3 px-4 py-3 bg-white border border-rule rounded-[8px]">
              <span className="font-sans text-[13px] text-ink">{t('limitReached')}</span>
              <a href={props.upgradeUrl} className={flatButtonClass()}>
                {t('upgrade')}
              </a>
            </div>
          )}

          <div className="mt-5 grid xl:grid-cols-[minmax(0,1fr)_320px] gap-x-10 gap-y-6 items-start">
            <form
              className="flex flex-col min-w-0"
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
            >
              <Section n={1} title={t('editor.sections.name')} htmlFor="routine-name">
                <input
                  id="routine-name"
                  className={field}
                  value={draft.name}
                  maxLength={MAX_ROUTINE_NAME}
                  placeholder={t('form.namePlaceholder')}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </Section>

              <Section n={2} title={t('editor.sections.brief')} hint={t('editor.hints.brief')} htmlFor="routine-brief">
                <div className="relative">
                  <textarea
                    id="routine-brief"
                    rows={5}
                    className={cn(field, 'resize-y leading-[1.55] pb-7')}
                    value={draft.brief}
                    maxLength={MAX_ROUTINE_BRIEF}
                    placeholder={t('form.briefPlaceholder')}
                    onChange={(e) => set({ brief: e.target.value })}
                  />
                  <span className="absolute right-3 bottom-2.5 font-mono text-[10.5px] text-ink-muted">
                    {draft.brief.length} / {MAX_ROUTINE_BRIEF}
                  </span>
                </div>
              </Section>

              <Section n={3} title={t('editor.sections.accounts')} hint={t('editor.hints.accounts', { max: MAX_ROUTINE_ACCOUNTS })}>
                {accounts.length === 0 ? (
                  <Link href={`/workspace/${props.workspaceId}/connections`} className="font-sans text-[13px] text-flame hover:underline">
                    {t('form.noAccounts')}
                  </Link>
                ) : (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-sans text-[13px] text-ink-soft">{t('form.accountsCount', { selected: draft.accountIds.length, total: accounts.length })}</span>
                      <button
                        type="button"
                        onClick={() =>
                          set({
                            accountIds:
                              draft.accountIds.length === Math.min(accounts.length, MAX_ROUTINE_ACCOUNTS)
                                ? []
                                : accounts.slice(0, MAX_ROUTINE_ACCOUNTS).map((a) => a.id),
                          })
                        }
                        className="font-sans text-[13px] text-ink hover:underline"
                      >
                        {draft.accountIds.length === Math.min(accounts.length, MAX_ROUTINE_ACCOUNTS) ? t('editor.clearAll') : t('editor.selectAll')}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {accounts.map((a) => {
                        const on = draft.accountIds.includes(a.id)
                        const full = !on && draft.accountIds.length >= MAX_ROUTINE_ACCOUNTS
                        return (
                          <button
                            key={a.id}
                            type="button"
                            role="checkbox"
                            aria-checked={on}
                            disabled={full}
                            onClick={() => toggleAccount(a.id)}
                            title={a.label}
                            className={cn(
                              'flex items-center gap-2.5 h-9 px-3 rounded-[6px] border bg-white text-left transition-colors disabled:opacity-50',
                              on ? 'border-ink' : 'border-rule hover:border-rule-strong',
                            )}
                          >
                            <span className={cn('flex items-center justify-center w-3.5 h-3.5 shrink-0 rounded-[3px] border', on ? 'bg-ink border-ink' : 'border-rule-strong bg-white')}>
                              {on && <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />}
                            </span>
                            <PlatformIcon platform={a.platform} size={14} />
                            <span className="font-sans text-[13px] text-ink truncate">{a.label}</span>
                          </button>
                        )
                      })}
                    </div>
                  </>
                )}
              </Section>

              <Section n={4} title={t('editor.sections.cadence')}>
                <div className="inline-flex w-fit p-[3px] bg-band border border-rule rounded-[6px]">
                  {(['weekly', 'interval'] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={draft.cadenceKind === k}
                      onClick={() => set({ cadenceKind: k })}
                      className={cn(
                        'px-3 h-7 rounded-[4px] font-sans text-[13px] transition-colors',
                        draft.cadenceKind === k ? 'bg-white text-ink font-semibold shadow-sm' : 'text-ink-soft hover:text-ink',
                      )}
                    >
                      {t(`form.${k}`)}
                    </button>
                  ))}
                </div>
                {draft.cadenceKind === 'weekly' ? (
                  <div className="flex flex-wrap gap-2">
                    {[1, 2, 3, 4, 5, 6, 7].map((d) => {
                      const on = draft.days.includes(d)
                      return (
                        <button
                          key={d}
                          type="button"
                          aria-pressed={on}
                          aria-label={weekdayName(d, props.locale)}
                          onClick={() => toggleDay(d)}
                          className={cn(
                            'w-[52px] h-8 rounded-[6px] border font-sans text-[13px] transition-colors',
                            on ? 'bg-ink border-ink text-white font-semibold' : 'bg-white border-rule text-ink-soft hover:border-rule-strong',
                          )}
                        >
                          {weekdayName(d, props.locale, 'short')}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <label htmlFor="routine-every" className="font-sans text-[13px] text-ink-soft">
                      {t('editor.every')}
                    </label>
                    <input
                      id="routine-every"
                      type="number"
                      min={1}
                      max={MAX_INTERVAL_DAYS}
                      className={cn(field, 'w-20 font-mono')}
                      value={draft.everyDays}
                      onChange={(e) => set({ everyDays: Math.max(1, Math.min(MAX_INTERVAL_DAYS, Number(e.target.value) || 1)) })}
                    />
                    <span className="font-sans text-[13px] text-ink-soft">{t('editor.days')}</span>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-sans text-[13px] text-ink-soft">{t('form.time')}</span>
                  {/* The composer's clock, so a routine's time is picked the way a post's is. */}
                  <TimeField value={draft.time} onChange={(time) => set({ time })} className="w-[130px] flex-none" />
                  <label htmlFor="routine-tz" className="font-sans text-[13px] text-ink-soft">
                    {t('form.timezone')}
                  </label>
                  <div className="relative">
                    <select
                      id="routine-tz"
                      value={draft.timezone}
                      onChange={(e) => set({ timezone: e.target.value })}
                      className={cn(field, 'appearance-none pr-8 w-[220px] truncate')}
                    >
                      {/* A saved zone the runtime cannot enumerate still shows as itself. */}
                      {!zones.some((z) => z.id === draft.timezone) && <option value={draft.timezone}>{zoneLabel(draft.timezone)}</option>}
                      {zones.map((z) => (
                        <option key={z.id} value={z.id}>
                          {z.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted" />
                  </div>
                </div>
              </Section>

              <Section n={5} title={t('editor.sections.mode')} hint={t('editor.hints.mode')}>
                <div role="radiogroup" aria-label={t('editor.sections.mode')} className="flex flex-col bg-white border border-rule rounded-[8px] overflow-hidden">
                  {ROUTINE_MODES.map((m) => {
                    const on = draft.mode === m
                    return (
                      <button
                        key={m}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => set({ mode: m })}
                        className={cn('flex items-start gap-3 px-3.5 py-3 text-left border-b border-rule last:border-b-0 transition-colors', on ? 'bg-band' : 'hover:bg-band/50')}
                      >
                        <Radio on={on} />
                        <span className="flex flex-col gap-0.5">
                          <span className="font-sans text-[13.5px] font-medium text-ink">{t(`modes.${m}`)}</span>
                          <span className="font-sans text-[12.5px] text-ink-soft">{t(`modeHints.${m}`)}</span>
                        </span>
                      </button>
                    )
                  })}
                </div>
                <div className="flex items-center gap-3">
                  <label htmlFor="routine-max" className="font-sans text-[13px] text-ink-soft">
                    {t('form.maxPosts')}
                  </label>
                  <div className="flex items-center bg-white border border-rule rounded-[6px]">
                    <button type="button" aria-label="−" onClick={() => setMax(draft.maxPostsPerRun - 1)} className="flex items-center justify-center w-8 h-8 text-ink-muted hover:text-ink">
                      <Minus className="w-3 h-3" />
                    </button>
                    <input
                      id="routine-max"
                      type="number"
                      min={1}
                      max={MAX_POSTS_PER_RUN}
                      value={draft.maxPostsPerRun}
                      onChange={(e) => setMax(Number(e.target.value))}
                      className="w-10 h-8 text-center bg-transparent border-x border-rule font-mono text-[13px] text-ink focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button type="button" aria-label="+" onClick={() => setMax(draft.maxPostsPerRun + 1)} className="flex items-center justify-center w-8 h-8 text-ink-muted hover:text-ink">
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                  <span className="font-sans text-[13px] text-ink-muted">{t('editor.ofMax', { max: MAX_POSTS_PER_RUN })}</span>
                </div>
              </Section>

              <Section n={6} title={t('editor.sections.howItRuns')} hint={t('editor.hints.howItRuns')}>
                {draft.triggerKind !== 'webhook' && (
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('editor.sections.howItRuns')}>
                    {FORM_TABS.map((id) => {
                      const on = tab === id
                      const logo = id === 'other' ? (otherAi ? { logo: otherAi.logo, invert: otherAi.invert } : null) : TAB_LOGO[id]
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => pickTab(id)}
                          className={cn(
                            'inline-flex items-center gap-1.5 h-8 px-3 rounded-[6px] border bg-white font-sans text-[13px] transition-colors',
                            on ? 'border-ink text-ink font-semibold' : 'border-rule text-ink-soft hover:border-rule-strong',
                          )}
                        >
                          {logo ? <AiLogo ai={logo} size={14} /> : null}
                          {id === 'other' ? otherAi?.name ?? t('setup.tabs.other') : t(`setup.tabs.${id}`)}
                        </button>
                      )
                    })}
                  </div>
                )}
                <HowItRunsCards
                  draft={draft}
                  set={set}
                  tab={tab}
                  aiLabel={aiLabel}
                  promptCopied={copied === 'prompt'}
                  onCopyPrompt={() => void copy('prompt', t('triggerSetup.claudePrompt'))}
                  t={t}
                />
              </Section>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-5 border-t border-rule">
                <span className="font-sans text-[13px] text-ink-soft">
                  {draft.triggerKind === 'webhook' ? t('editor.nothingRunsWebhook') : t('editor.nothingRuns', { ai: aiLabel })}
                </span>
                <span className="flex items-center gap-2">
                  <Link href={back} className={flatButtonClass()}>
                    {t('form.cancel')}
                  </Link>
                  <button type="submit" disabled={!valid || saving} className={flatButtonClass('primary')}>
                    {saving ? t('form.saving') : t('form.save')}
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  </button>
                </span>
              </div>
            </form>

            <aside className="xl:sticky xl:top-6 flex flex-col">
              <div className="flex flex-col gap-2.5 py-4 border-t border-rule">
                <span className={label}>{t('editor.preview')}</span>
                <p className="font-ibm-plex font-light text-[18px] leading-[1.45] text-ink" aria-live="polite">
                  {sentence}
                </p>
              </div>
              <div className="flex flex-col gap-2.5 py-4 border-t border-rule">
                <span className={label}>{t('editor.nextRuns')}</span>
                {nextRuns.length === 0 ? (
                  <span className="font-sans text-[13px] text-ink-muted">{t('noNextDue')}</span>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {nextRuns.map((at) => (
                      <li key={at} className="flex items-center gap-2 font-mono text-[12px] text-ink">
                        <CalendarDays className="w-3.5 h-3.5 text-ink-muted" aria-hidden />
                        {dueStamp(at, draft.timezone, props.locale)}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {!editing && (
                <div className="flex flex-col gap-2.5 py-4 border-t border-rule">
                  <span className={label}>{t('editor.fromChat')}</span>
                  <p className="font-sans text-[12.5px] leading-[1.55] text-ink-soft">{t('editor.fromChatBody')}</p>
                  <div className="flex flex-col gap-2 p-3 rounded-[8px] bg-ink">
                    <code className="font-mono text-[11.5px] leading-[1.6] text-paper whitespace-pre-wrap break-words">
                      <span className="text-flame">❯ </span>
                      {chat}
                    </code>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-paper/50">manage_routine · MCP</span>
                      <button type="button" onClick={() => void copy('chat', chat)} className="flex items-center gap-1.5 font-sans text-[12px] text-paper hover:text-white">
                        {copied === 'chat' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copied === 'chat' ? t('setup.copied') : t('editor.copy')}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      </div>
    </PageShell>
  )
}

function Radio({ on }: { on: boolean }) {
  return (
    <span className={cn('mt-[2px] flex items-center justify-center w-4 h-4 shrink-0 rounded-full border', on ? 'border-ink' : 'border-rule-strong bg-white')}>
      {on && <span className="w-2 h-2 rounded-full bg-ink" />}
    </span>
  )
}

/**
 * "How it runs" (D7o5JW section 06): for Claude and ChatGPT, Antwork can start
 * each run (most reliable) or the AI runs it on its own schedule; Grok, Codex
 * and others run it on their own schedule only. A webhook stays one link away.
 */
function HowItRunsCards(props: {
  draft: Draft
  set: (patch: Partial<Draft>) => void
  tab: SetupTabId
  aiLabel: string
  promptCopied: boolean
  onCopyPrompt: () => void
  t: Translate
}) {
  const { draft, set, tab, aiLabel, t } = props
  const antwork = antworkTriggerFor(tab)
  const kind: RoutineTriggerKind = draft.triggerKind
  const card = (on: boolean) => cn('flex flex-col gap-3 p-4 rounded-[8px] border bg-white text-left', on ? 'border-ink' : 'border-rule')
  const link = 'w-fit font-sans text-[13px] text-ink-soft underline underline-offset-2 hover:text-ink'

  if (kind === 'webhook') {
    return (
      <>
        <div className={card(true)}>
          <span className="flex items-start gap-3">
            <Radio on />
            <span className="flex flex-col gap-0.5">
              <span className="font-sans text-[13.5px] font-semibold text-ink">{t('howItRuns.webhookTitle')}</span>
              <span className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('triggers.hints.webhook')}</span>
            </span>
          </span>
        </div>
        <button type="button" className={link} onClick={() => set({ triggerKind: antwork ?? 'own_scheduler' })}>
          {t('howItRuns.backToAi', { ai: aiLabel })}
        </button>
      </>
    )
  }

  const antworkOn = antwork !== null && kind === antwork
  return (
    <>
      {antwork && (
        <div className={card(antworkOn)}>
          <button type="button" role="radio" aria-checked={antworkOn} onClick={() => set({ triggerKind: antwork })} className="flex items-start gap-3 text-left">
            <Radio on={antworkOn} />
            <span className="flex flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-sans text-[13.5px] font-semibold text-ink">{t('howItRuns.startsTitle', { ai: aiLabel })}</span>
                <span className="px-1.5 py-[1px] rounded-[3px] bg-flame-tint font-mono text-[10px] uppercase tracking-[0.1em] text-flame">{t('howItRuns.mostReliable')}</span>
              </span>
              {antworkOn && (
                <span className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
                  {antwork === 'claude_routine' ? t('triggers.hints.claude_routine') : t('howItRuns.chatgptSub')}
                </span>
              )}
            </span>
          </button>
          {antworkOn && antwork === 'claude_routine' && (
            <ol className="flex flex-col gap-3 pl-7">
              <li className="flex items-start gap-3 font-sans text-[13px] leading-[1.5] text-ink">
                <span className="font-mono text-[11px] text-ink-muted pt-[2px]">1</span>
                <span className="flex-1">{t('howItRuns.claudeStep1')}</span>
                <button type="button" onClick={props.onCopyPrompt} className="flex items-center gap-1 shrink-0 font-sans text-[12.5px] font-medium text-flame hover:underline">
                  {props.promptCopied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {props.promptCopied ? t('setup.copied') : t('howItRuns.promptLink')}
                </button>
              </li>
              <li className="flex items-start gap-3 font-sans text-[13px] leading-[1.5] text-ink">
                <span className="font-mono text-[11px] text-ink-muted pt-[2px]">2</span>
                <span className="flex flex-col gap-2.5 flex-1 min-w-0">
                  {t('howItRuns.claudeStep2')}
                  <label htmlFor="routine-fire-url" className="font-sans text-[12.5px] text-ink-soft">
                    {t('triggers.fireUrl')}
                  </label>
                  <input
                    id="routine-fire-url"
                    className={cn(field, 'font-mono text-[12px]')}
                    value={draft.fireUrl}
                    placeholder={t('triggers.fireUrlPlaceholder')}
                    onChange={(e) => set({ fireUrl: e.target.value })}
                  />
                  <label htmlFor="routine-token" className="font-sans text-[12.5px] text-ink-soft">
                    {t('triggers.token')}
                  </label>
                  <span className="relative">
                    <input
                      id="routine-token"
                      type="password"
                      autoComplete="off"
                      className={cn(field, 'pr-8 font-mono text-[12px]')}
                      value={draft.token}
                      placeholder={t('triggers.tokenPlaceholder')}
                      onChange={(e) => set({ token: e.target.value })}
                    />
                    <Lock className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-ink-muted" />
                  </span>
                  {draft.tokenLast4 && !draft.token && <span className="font-sans text-[12px] text-ink-muted">{t('triggers.tokenKept', { last4: draft.tokenLast4 })}</span>}
                </span>
              </li>
            </ol>
          )}
        </div>
      )}

      <div className={card(kind === 'own_scheduler')}>
        <button type="button" role="radio" aria-checked={kind === 'own_scheduler'} onClick={() => set({ triggerKind: 'own_scheduler' })} className="flex items-start gap-3 text-left">
          <Radio on={kind === 'own_scheduler'} />
          <span className="flex flex-col gap-0.5">
            <span className="flex items-center gap-2 font-sans text-[13.5px] font-semibold text-ink">
              {!antwork && tab === 'other' && <Bot className="w-4 h-4 text-ink-muted" aria-hidden />}
              {t('howItRuns.ownTitle', { ai: aiLabel })}
            </span>
            <span className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
              {antwork ? t('editor.ownSub') : t('editor.ownOnly', { ai: aiLabel })}
            </span>
          </span>
        </button>
      </div>

      <button type="button" className={link} onClick={() => set({ triggerKind: 'webhook' })}>
        {t('editor.webhookLink')}
      </button>
    </>
  )
}
