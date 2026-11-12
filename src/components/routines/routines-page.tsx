'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Link } from '@/i18n/routing'
import { toast } from 'sonner'
import { ArrowRight, Bot, CircleAlert, Ellipsis, Pencil, Play, Plus, Repeat, Trash2, Wand2, X, Zap } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { Panel, AppEmptyState } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { reportHandledError } from '@/lib/error-reporting'
import { useBillingHref } from '@/hooks/use-billing-href'
import { cn } from '@/lib/utils'
import { resolveLocalZone } from '@/lib/timezones'
import type { PublicRoutine } from '@/lib/routines/routines'
import {
  RoutineForm,
  RunsPanel,
  SetupPanel,
  TriggerSetupPanel,
  cadenceOf,
  draftFrom,
  triggerOf,
  type Draft,
} from './routine-panels'
import {
  aiName,
  cadencePhrase,
  nextRunLabel,
  platformName,
  problemRun,
  problemText,
  routinePlatforms,
  routineSentence,
  runDots,
  runsInLabel,
  type RunDot,
} from './routine-sentence'
import { connectedAis, suggestRoutines, type SuggestedAi, type SuggestionKey } from './routine-suggestions'
import { AiLogo, PlatformDot, WeekStrip } from './routine-visuals'
import { RoutineSuggestionsPanel } from './routine-suggestions-panel'

/**
 * Routines: plans the user's own AI follows on a schedule (`src/lib/routines/`).
 *
 * Built from the Pencil frame "Routines · Concept A2 · Compact rows": one list,
 * a row per routine read as a sentence, with its switch, its last runs as
 * dots, the next run and what starts it. A run that went wrong shows under its
 * row with "Run it now" and "Check setup". Creating, editing and the hand-off
 * to the user's AI happen in a side panel.
 */

// Handle-first platforms show `@handle` (two Instagram accounts often share a display name); the rest show the page or profile name.
const HANDLE_PLATFORMS = new Set(['instagram', 'x', 'twitter', 'tiktok', 'threads', 'bluesky', 'mastodon'])

function accountChipLabel(a: { platform: string; accountName?: string; accountHandle?: string }): string {
  const handle = (a.accountHandle ?? '').replace(/^@/, '')
  if (handle && HANDLE_PLATFORMS.has(a.platform)) return `@${handle}`
  return a.accountName || handle || platformName(a.platform)
}

type DrawerState = { kind: 'new'; preset?: Partial<Draft> } | { kind: 'edit'; id: string; focusTrigger?: boolean } | { kind: 'setup'; id: string } | null

const DOT_CLASS: Record<RunDot, string> = {
  ran: 'bg-[#22A06B]',
  missed: 'bg-[#E5533D]',
  pending: 'bg-[#F2B66D]',
  none: 'bg-[#E5E2DC]',
}

const COLS = 'flex flex-wrap items-center gap-x-4 gap-y-2 md:grid md:grid-cols-[36px_minmax(0,1fr)_120px_150px_170px_24px] md:gap-4'
const HEAD = 'font-mono text-[10px] tracking-[0.1em] uppercase text-[#8C857D]'

export function RoutinesPage({ workspaceId }: { workspaceId: string }) {
  const { user, loading: authLoading } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const t = useTranslations('routines')
  const locale = useLocale()

  // A new routine starts in the user's own time zone; the dropdown changes it.
  const zone = resolveLocalZone()
  const [rows, setRows] = useState<PublicRoutine[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [drawer, setDrawer] = useState<DrawerState>(null)
  const [draft, setDraft] = useState<Draft>(() => draftFrom(null, zone))
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<PublicRoutine | null>(null)
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null)
  // The AIs on the user's account, for "Suggested for you". Empty until read, and if the read fails.
  const [ais, setAis] = useState<SuggestedAi[]>([])
  const [aiId, setAiId] = useState<string | null>(null)

  const base = `/api/workspace/${workspaceId}/routines`

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      if (!user) throw new Error('Not signed in')
      const token = await user.getIdToken()
      const res = await fetch(`${base}${path}`, {
        ...init,
        headers: { Authorization: `Bearer ${token}`, ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
      })
      const data = await res
        .json()
        // error-reporting: log-only — a non-JSON answer falls through to the status check below.
        .catch(() => ({}))
      if (!res.ok) {
        if (typeof data?.upgradeUrl === 'string') setUpgradeUrl(data.upgradeUrl)
        throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
      }
      return data
    },
    [user, base],
  )

  const load = useCallback(async () => {
    try {
      const data = await call('')
      setRows(data.routines ?? [])
      setLoadError(null)
    } catch (error) {
      // error-reporting: log-only — a non-member is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : t('loadFailed'))
      setRows([])
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  useEffect(() => {
    if (!user) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch('/api/user/mcp-clients', { headers: { Authorization: `Bearer ${await user.getIdToken()}` } })
        if (!res.ok) return
        const data = (await res.json()) as { clients?: Array<{ clientName: string; surface?: string | null }> }
        if (!cancelled) setAis(connectedAis(data.clients ?? []))
      } catch {
        // error-reporting: log-only — suggestions then read as "connect your AI"; the page works without them.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user])

  const platformOf = useMemo(() => {
    const map = new Map(socialAccounts.map((a) => [a.id, a.platform as string]))
    return (id: string) => map.get(id)
  }, [socialAccounts])

  const tr = t as unknown as (key: string, values?: Record<string, string | number>) => string
  const fmt = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : ''

  const open = (state: DrawerState) => {
    const target = state && state.kind !== 'new' ? rows?.find((r) => r.id === state.id) ?? null : null
    const fresh = draftFrom(state?.kind === 'edit' ? target : null, zone)
    // A new routine starts the way the chosen AI can run it (`HowItRuns`).
    const fromAi = state?.kind === 'new' && ai ? { triggerKind: ai.trigger } : {}
    setDraft(state?.kind === 'new' && state.preset ? { ...fresh, ...fromAi, ...state.preset } : { ...fresh, ...fromAi })
    setUpgradeUrl(null)
    setDrawer(state)
  }

  const save = async () => {
    setSaving(true)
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
      const editId = drawer?.kind === 'edit' ? drawer.id : null
      const data = editId ? await call(`/${editId}`, { method: 'PATCH', body }) : await call('', { method: 'POST', body })
      toast.success(t('saved'))
      await load()
      // A new routine goes straight to its hand-off: it does nothing until the AI side is set up.
      setDrawer(editId ? null : { kind: 'setup', id: data.routine.id })
    } catch (error) {
      // error-reporting: log-only — a refused field or the plan limit, shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setSaving(false)
    }
  }

  const toggle = async (r: PublicRoutine) => {
    setBusy(r.id)
    try {
      await call(`/${r.id}`, { method: 'PATCH', body: JSON.stringify({ status: r.status === 'active' ? 'paused' : 'active' }) })
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.routines.toggle')
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const remove = async (r: PublicRoutine) => {
    setBusy(r.id)
    try {
      await call(`/${r.id}`, { method: 'DELETE' })
      toast.success(t('deleted'))
      setDeleting(null)
      if (drawer && drawer.kind !== 'new' && drawer.id === r.id) setDrawer(null)
      await load()
    } catch (error) {
      reportHandledError(error, 'ui.routines.delete')
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const runNow = async (r: PublicRoutine) => {
    const antwork = (r.trigger?.kind ?? 'own_scheduler') !== 'own_scheduler'
    if (!antwork) {
      // Antwork cannot start an AI it does not reach: the run starts where the prompt is pasted.
      try {
        await navigator.clipboard.writeText(t('setup.promptText', { name: r.name, id: r.id }))
        toast.success(t('runNow.promptCopied', { ai: aiName(r, tr) }))
      } catch {
        // error-reporting: log-only — a browser that refuses the clipboard; the setup panel has the prompt.
        open({ kind: 'setup', id: r.id })
      }
      return
    }
    setBusy(r.id)
    try {
      const data = await call(`/${r.id}/run`, { method: 'POST' })
      if (data.outcome === 'fired') {
        // The session link of the run just started (runs are newest first), when the AI returned one (Claude).
        const session = (data.routine as PublicRoutine | undefined)?.runs?.[0]?.sessionUrl
        toast.success(
          t('runNow.started', { ai: aiName(r, tr) }),
          session ? { action: { label: t('runNow.watch', { ai: aiName(r, tr) }), onClick: () => window.open(session, '_blank', 'noopener') } } : undefined,
        )
      }
      else if (data.outcome === 'already_fired') toast.success(t('runNow.already'))
      else if (data.outcome === 'retry') toast.message(t('runNow.retry'))
      else if (data.outcome === 'fire_failed') toast.error(tr(`runsExtra.reasons.${data.reason ?? 'other'}`))
      await load()
    } catch (error) {
      // error-reporting: log-only — a refusal (paused, no access) worded by the server.
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || rows === null) return <BrandedLoading />

  const active = rows.filter((r) => r.status === 'active')
  const soonest = active
    .filter((r) => r.nextDueAt)
    .sort((a, b) => (a.nextDueAt ?? '').localeCompare(b.nextDueAt ?? ''))[0]
  const summary = [
    t('summary.count', { count: rows.length }),
    t('summary.on', { count: active.length }),
    soonest ? t('summary.next', { when: nextRunLabel(soonest.nextDueAt, soonest.cadence.timezone, { locale, t: tr, relative: true }) }) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  const drawerRoutine = drawer && drawer.kind !== 'new' ? rows.find((r) => r.id === drawer.id) ?? null : null

  const ai = ais.find((a) => a.id === aiId) ?? ais[0] ?? null
  const suggestions = suggestRoutines({
    accounts: socialAccounts.map((a) => ({ id: a.id, platform: a.platform as string })),
    nameOf: (key: SuggestionKey) => t(`suggestions.presets.${key}.name`),
    existingNames: rows.map((r) => r.name),
  })
  const suggestionsPanel = (compact: boolean) => (
    <RoutineSuggestionsPanel
      suggestions={suggestions}
      ais={ais}
      ai={ai}
      onPickAi={setAiId}
      onUse={(preset) => open({ kind: 'new', preset })}
      platformOf={platformOf}
      workspaceId={workspaceId}
      timezone={zone}
      locale={locale}
      compact={compact}
      t={tr}
    />
  )

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pt-6 md:pt-8 pb-10">
        <div className="flex flex-col gap-6 w-full">
          <header className="flex items-end justify-between gap-4 flex-wrap">
            <div className="flex flex-col gap-1.5 min-w-0">
              <span className="font-mono text-[11px] tracking-[0.08em] text-flame">{t('eyebrow')}</span>
              <h1 className="font-sans text-[26px] leading-tight font-semibold text-ink">{t('heading')}</h1>
              {rows.length > 0 && <p className="font-sans text-[14px] text-ink-muted">{summary}</p>}
              <Link href="/docs/autopilot" className="font-sans text-[12.5px] font-semibold text-flame hover:underline w-fit">
                {t('docsLink')} →
              </Link>
            </div>
            {rows.length > 0 && (
              <RaisedButton variant="primary" onClick={() => open({ kind: 'new' })} className="gap-2 px-4 py-2.5 rounded-[8px] font-sans text-[13px] font-semibold">
                <Plus className="w-3.5 h-3.5" />
                {t('new')}
              </RaisedButton>
            )}
          </header>

          {loadError && (
            <Panel>
              <AppEmptyState icon={Repeat} title={t('loadFailed')} description={loadError} />
            </Panel>
          )}

          {upgradeUrl && !drawer && (
            <Panel className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="font-sans text-[13px] text-ink">{t('limitReached')}</span>
              <a href={upgradeUrl} className="font-sans text-[13px] font-semibold text-flame hover:underline">
                {t('upgrade')}
              </a>
            </Panel>
          )}

          {!loadError && rows.length === 0 && (
            <Panel>
              <AppEmptyState
                icon={Repeat}
                title={t('empty.title')}
                description={t('empty.description')}
                action={
                  <RaisedButton variant="primary" onClick={() => open({ kind: 'new' })} className="gap-2 px-4 py-2.5 rounded-[8px] font-sans text-[13px] font-semibold">
                    <Plus className="w-3.5 h-3.5" />
                    {t('new')}
                  </RaisedButton>
                }
              />
            </Panel>
          )}

          {!loadError && rows.length > 0 && (
            <div className="bg-white border border-rule rounded-[12px] overflow-hidden">
              <div className={cn(COLS, 'hidden md:grid px-5 py-2.5 bg-[#FBFAF7] border-b border-rule')}>
                <span />
                <span className={HEAD}>{t('columns.routine')}</span>
                <span className={HEAD}>{t('columns.lastRuns')}</span>
                <span className={HEAD}>{t('columns.nextRun')}</span>
                <span className={HEAD}>{t('columns.runsIn')}</span>
                <span />
              </div>
              {rows.map((r) => (
                <RoutineRow
                  key={r.id}
                  routine={r}
                  busy={busy === r.id}
                  locale={locale}
                  t={tr}
                  platformOf={platformOf}
                  onToggle={() => void toggle(r)}
                  onEdit={() => open({ kind: 'edit', id: r.id })}
                  onSetup={() => open({ kind: 'setup', id: r.id })}
                  onEditTrigger={() => open({ kind: 'edit', id: r.id, focusTrigger: true })}
                  onDelete={() => setDeleting(r)}
                  onRunNow={() => void runNow(r)}
                />
              ))}
            </div>
          )}

          {!loadError && suggestionsPanel(rows.length > 0)}
        </div>
      </div>

      <Dialog open={drawer !== null} onOpenChange={(o) => !o && !saving && setDrawer(null)}>
        <DialogContent
          className={cn(
            'max-w-[calc(100vw-2rem)] max-h-[calc(100vh-2rem)] p-0 gap-0 overflow-hidden bg-paper border-[1.5px] border-ink rounded-[4px]',
            'shadow-[0_6px_0_0_theme(colors.lift)] [&>button]:hidden',
            drawer?.kind === 'setup' ? 'w-[640px] sm:max-w-[640px]' : 'w-[900px] sm:max-w-[900px]',
          )}
        >
          {(drawer?.kind === 'new' || drawer?.kind === 'edit') && (
            <RoutineForm
              draft={draft}
              setDraft={setDraft}
              accounts={socialAccounts.map((a) => ({ id: a.id, label: accountChipLabel(a), platform: a.platform as string }))}
              title={drawer.kind === 'edit' ? t('form.editTitle') : t('form.createTitle')}
              saving={saving}
              onSave={save}
              onCancel={() => setDrawer(null)}
              locale={locale}
              workspaceId={workspaceId}
              t={t}
              focusTrigger={drawer.kind === 'edit' && drawer.focusTrigger}
              ai={ai}
              notice={
                upgradeUrl ? (
                  <div className="flex items-center justify-between gap-3 px-4 py-3 bg-band border-[1.5px] border-flame rounded-[4px]">
                    <span className="font-sans text-[13px] text-ink">{t('limitReached')}</span>
                    <a href={upgradeUrl} className="font-sans text-[13px] font-semibold text-flame hover:underline">
                      {t('upgrade')}
                    </a>
                  </div>
                ) : undefined
              }
            />
          )}
          {drawer?.kind === 'setup' && drawerRoutine && (
            <div className="flex flex-col min-w-0 max-h-[calc(100vh-2rem)]">
              <div className="flex items-start justify-between gap-5 px-6 pt-[18px] pb-3.5 shrink-0">
                <div className="flex flex-col items-start gap-[7px] min-w-0">
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.13em] text-[#8C857D]">{t('form.eyebrow')}</span>
                  <DialogTitle className="font-ibm-plex text-[21px] font-bold leading-tight text-ink">{drawerRoutine.name || t('setup.title')}</DialogTitle>
                  <DialogDescription className="sr-only">{routineSentence(drawerRoutine, { locale, t: tr, platformOf })}</DialogDescription>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawer(null)}
                  aria-label={t('form.cancel')}
                  className="flex items-center justify-center w-8 h-8 shrink-0 bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors"
                >
                  <X className="w-[15px] h-[15px]" />
                </button>
              </div>
              {/* The routine as a picture (Pencil EdZL5): AI → networks, and the week. */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-band border-y-[1.5px] border-b-ink border-t-rule shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex items-center justify-center w-[34px] h-[34px] shrink-0 bg-white border border-rule rounded-[8px]">
                    {(() => {
                      // Antwork-started triggers name their AI; an own-schedule routine shows the one chosen.
                      const kind = drawerRoutine.trigger?.kind ?? 'own_scheduler'
                      const logo =
                        kind === 'claude_routine' ? '/claude-logo.png' : kind === 'chatgpt_events' ? '/mcp-clients/chatgpt-logo.png' : kind === 'webhook' ? null : ai?.logo
                      return logo ? (
                        <AiLogo ai={{ logo, invert: kind === 'own_scheduler' ? ai?.invert : false }} size={20} />
                      ) : (
                        <Bot className="w-5 h-5 text-[#8C857D]" />
                      )
                    })()}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0 text-[#8C857D]" aria-hidden />
                  <span className="flex flex-wrap items-center gap-[5px]">
                    {routinePlatforms(drawerRoutine.accountIds, platformOf).map((p) => (
                      <PlatformDot key={p} platform={p} />
                    ))}
                  </span>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {drawerRoutine.cadence.kind === 'weekly' && <WeekStrip days={drawerRoutine.cadence.days} />}
                  <span className="font-sans text-[11.5px] text-ink-muted">
                    {cadencePhrase(drawerRoutine.cadence, locale, tr)} · {t(`modes.${drawerRoutine.mode}`)}
                  </span>
                </div>
              </div>
              <div className="flex flex-col gap-4 p-6 overflow-y-auto">
                {(drawerRoutine.trigger?.kind ?? 'own_scheduler') === 'own_scheduler' ? (
                  <SetupPanel key={`${drawerRoutine.id}:${ai?.id ?? ''}`} routine={drawerRoutine} cadence={cadencePhrase(drawerRoutine.cadence, locale, tr)} t={t} ai={ai} />
                ) : (
                  <TriggerSetupPanel routine={drawerRoutine} t={t} onEditTrigger={() => open({ kind: 'edit', id: drawerRoutine.id, focusTrigger: true })} />
                )}
                <RunsPanel routine={drawerRoutine} fmt={fmt} t={t} />
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('form.delete')}</AlertDialogTitle>
            <AlertDialogDescription>{t('form.confirmDelete')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('form.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleting && void remove(deleting)}>{t('form.delete')}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  )
}

function RoutineRow(props: {
  routine: PublicRoutine
  busy: boolean
  locale: string
  t: (key: string, values?: Record<string, string | number>) => string
  platformOf: (id: string) => string | undefined
  onToggle: () => void
  onEdit: () => void
  onSetup: () => void
  onEditTrigger: () => void
  onDelete: () => void
  onRunNow: () => void
}) {
  const { routine: r, t, locale } = props
  const upgradeHref = useBillingHref()
  const on = r.status === 'active'
  const platforms = routinePlatforms(r.accountIds, props.platformOf).map(platformName)
  const runsIn = runsInLabel(r, t)
  const problem = problemRun(r)
  // Claude refused the token or the trigger: the fix is a new token, so go straight to its field.
  const tokenProblem =
    r.trigger?.kind === 'claude_routine' &&
    !!problem &&
    ['token_invalid', 'no_access', 'routine_not_found'].includes(problem.fireError ?? '')

  return (
    <div className="border-b border-rule last:border-b-0">
      <div className={cn(COLS, 'px-5 py-4', !on && 'opacity-60')}>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? t('form.pause') : t('form.resume')}
          disabled={props.busy}
          onClick={props.onToggle}
          className={cn(
            'relative w-9 h-5 shrink-0 rounded-full transition-colors disabled:opacity-60 order-1 md:order-none',
            on ? 'bg-[#22A06B]' : 'bg-[#D9D3C7]',
          )}
        >
          <span className={cn('absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all', on ? 'left-[18px]' : 'left-0.5')} />
        </button>

        <button type="button" onClick={props.onSetup} className="order-2 md:order-none flex-1 flex flex-col gap-1.5 text-left min-w-0 basis-[calc(100%-96px)] md:basis-auto">
          {r.name.trim() && <span className="font-sans text-[12px] font-semibold leading-[1.3] text-ink-soft truncate">{r.name}</span>}
          <span className="font-sans text-[14px] leading-[1.45] text-ink">{routineSentence(r, { locale, t, platformOf: props.platformOf })}</span>
          <span className="flex flex-wrap gap-1.5">
            {[...platforms, t(`chips.${r.mode}`)].map((c) => (
              <span key={c} className="px-1.5 py-0.5 rounded-[5px] bg-[#F1EDE5] font-sans text-[11px] text-ink-muted">
                {c}
              </span>
            ))}
          </span>
        </button>

        {/* Mobile: the sentence and its switch and menu first, the run details on a second line under the sentence. */}
        <span className="order-4 md:order-none ml-[52px] md:ml-0 flex items-center gap-1" aria-label={t('columns.lastRuns')}>
          {runDots(r.runs).map((d, i) => (
            <span key={i} className={cn('w-2.5 h-2.5 rounded-full', DOT_CLASS[d])} />
          ))}
        </span>

        <span className={cn('order-5 md:order-none font-sans text-[13px] font-medium', on ? 'text-ink' : 'text-ink-muted')}>
          {on ? nextRunLabel(r.nextDueAt, r.cadence.timezone, { locale, t }) || t('noNextDue') : t('status.paused')}
        </span>

        <span className="order-6 md:order-none basis-full md:basis-auto pl-[52px] md:pl-0 flex items-center gap-1.5 font-sans text-[12px] text-ink-muted min-w-0">
          <Zap className={cn('w-3 h-3 shrink-0', runsIn.antwork ? 'text-[#15803D]' : 'text-[#B45309]')} />
          <span className="truncate">{runsIn.label}</span>
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger aria-label={t('menu.label')} className="order-3 md:order-none ml-auto md:ml-0 p-1 -m-1 text-[#8C857D] hover:text-ink">
            <Ellipsis className="w-4 h-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuItem
              disabled={!on || props.busy}
              title={on ? undefined : t('menu.runNowPaused')}
              onSelect={props.onRunNow}
            >
              <Play className="w-3.5 h-3.5" />
              {t('menu.runNow')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={props.onEdit}>
              <Pencil className="w-3.5 h-3.5" />
              {t('menu.edit')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={props.onSetup}>
              <Wand2 className="w-3.5 h-3.5" />
              {t('menu.setup')}
            </DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={props.onDelete}>
              <Trash2 className="w-3.5 h-3.5" />
              {t('form.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {r.statusReason === 'plan' && (
        <div className="px-5 pb-3.5 md:pl-[72px]">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-[8px] bg-band">
            <CircleAlert className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
            <span className="font-sans text-[12px] text-ink-soft flex-1 min-w-0">{t('pausedForPlan')}</span>
            <Link href={upgradeHref({ plan: 'builder', reason: 'routines' }) as never} className="font-sans text-[12px] font-semibold text-flame hover:underline">
              {t('upgrade')}
            </Link>
          </div>
        </div>
      )}

      {problem && (
        <div className="px-5 pb-3.5 md:pl-[72px]">
          <div className="flex flex-wrap items-center gap-2 px-3 py-2 rounded-[8px] bg-[#FDF0EC]">
            <CircleAlert className="w-3.5 h-3.5 shrink-0 text-[#C2410C]" />
            <span className="font-sans text-[12px] text-[#7C2D12] flex-1 min-w-0">{problemText(problem, r, { locale, t })}</span>
            <button type="button" disabled={props.busy} onClick={props.onRunNow} className="font-sans text-[12px] font-semibold text-[#C2410C] hover:underline disabled:opacity-60">
              {t('alert.runNow')}
            </button>
            <span className="font-sans text-[12px] text-[#C2410C]">·</span>
            <button type="button" onClick={tokenProblem ? props.onEditTrigger : props.onSetup} className="font-sans text-[12px] font-semibold text-[#C2410C] hover:underline">
              {tokenProblem ? t('triggerSetup.changeToken') : t('alert.checkSetup')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
