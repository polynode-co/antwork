'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, CircleAlert, Copy, Pause, Play, Plus, Repeat, Trash2, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell, segmentClass } from '@/components/ui/app-page'
import { Panel, PanelHeader, AppEmptyState, inputClass, labelClass, readoutClass } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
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

/**
 * Routines: plans the user's own AI follows on its schedule
 * (`src/lib/routines/`). The list on the left, the selected routine (or the
 * form) on the right, with the prompt to paste into Claude, ChatGPT or Codex
 * and the recent runs, missed ones included.
 *
 * By default the user's AI runs it on its own schedule and the "Set it up"
 * panel is the whole hand-off. A routine can instead be started by Antwork at
 * each due time (`src/lib/routines/fire.ts`): a Claude routine's API trigger,
 * a ChatGPT event subscription, or a webhook.
 */

type Draft = {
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

type SetupTab = 'claude' | 'chatgpt' | 'codex'

const mono = 'font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]'

function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    // error-reporting: log-only — an old browser without zone support; UTC is the safe default.
    return 'UTC'
  }
}

function draftFrom(r: PublicRoutine | null, zone: string): Draft {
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

function triggerOf(d: Draft) {
  if (d.triggerKind !== 'claude_routine') return { kind: d.triggerKind }
  return { kind: d.triggerKind, fireUrl: d.fireUrl.trim(), ...(d.token.trim() ? { token: d.token.trim() } : {}) }
}

function cadenceOf(d: Draft): RoutineCadence {
  return d.cadenceKind === 'weekly'
    ? { kind: 'weekly', days: d.days, time: d.time, timezone: d.timezone }
    : { kind: 'interval', everyDays: d.everyDays, time: d.time, timezone: d.timezone }
}

/** ISO weekday (1 = Monday) to the locale's name. 2024-01-01 was a Monday. */
function weekdayName(day: number, locale: string, style: 'long' | 'short' = 'long'): string {
  return new Intl.DateTimeFormat(locale, { weekday: style, timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, day)))
}

export function RoutinesPage({ workspaceId }: { workspaceId: string }) {
  const { user, loading: authLoading } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const t = useTranslations('routines')
  const locale = useLocale()

  const zone = currentWorkspace?.settings?.defaultPostingSchedule?.timezone || browserZone()
  const [rows, setRows] = useState<PublicRoutine[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [editing, setEditing] = useState<'new' | 'edit' | null>(null)
  const [draft, setDraft] = useState<Draft>(() => draftFrom(null, zone))
  const [saving, setSaving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [upgradeUrl, setUpgradeUrl] = useState<string | null>(null)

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
      const list: PublicRoutine[] = data.routines ?? []
      setRows(list)
      setLoadError(null)
      setSelected((s) => (s && list.some((r) => r.id === s) ? s : (list[0]?.id ?? null)))
    } catch (error) {
      // error-reporting: log-only — a non-member is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : t('loadFailed'))
      setRows([])
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  const current = rows?.find((r) => r.id === selected) ?? null
  const accountLabel = useMemo(() => {
    const map = new Map(socialAccounts.map((a) => [a.id, `${a.accountName || a.accountHandle} · ${a.platform}`]))
    return (id: string) => map.get(id) ?? id
  }, [socialAccounts])

  const cadenceText = (c: RoutineCadence) => {
    const when = c.kind === 'weekly' ? c.days.map((d) => weekdayName(d, locale, 'short')).join(', ') : t('form.everyDays', { count: c.everyDays })
    return `${when} · ${c.time} (${c.timezone})`
  }
  const fmt = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso)) : ''

  const startNew = () => {
    setDraft(draftFrom(null, zone))
    setEditing('new')
    setConfirmDelete(false)
  }
  const startEdit = () => {
    setDraft(draftFrom(current, zone))
    setEditing('edit')
    setConfirmDelete(false)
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
      const data = editing === 'edit' && current
        ? await call(`/${current.id}`, { method: 'PATCH', body })
        : await call('', { method: 'POST', body })
      toast.success(t('saved'))
      setEditing(null)
      setSelected(data.routine.id)
      await load()
    } catch (error) {
      // error-reporting: log-only — a refused field or the plan limit, shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setSaving(false)
    }
  }

  const act = async (kind: 'toggle' | 'delete') => {
    if (!current) return
    setBusy(kind)
    try {
      if (kind === 'toggle') {
        await call(`/${current.id}`, { method: 'PATCH', body: JSON.stringify({ status: current.status === 'active' ? 'paused' : 'active' }) })
      } else {
        await call(`/${current.id}`, { method: 'DELETE' })
        toast.success(t('deleted'))
        setConfirmDelete(false)
      }
      await load()
    } catch (error) {
      reportHandledError(error, `ui.routines.${kind}`)
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || rows === null) return <BrandedLoading />

  const showForm = !loadError && (editing !== null || rows.length === 0)

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={t('eyebrow')}
          title={t('title')}
          description={t('subtitle')}
          actions={
            rows.length > 0 && (
              <RaisedButton variant="primary" onClick={startNew} className="gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold">
                <Plus className="w-3.5 h-3.5" />
                {t('new')}
              </RaisedButton>
            )
          }
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-10">
        <div className="flex flex-col gap-5 pt-6 max-w-[1180px]">
          {loadError && (
            <Panel>
              <AppEmptyState icon={Repeat} title={t('loadFailed')} description={loadError} />
            </Panel>
          )}

          {upgradeUrl && (
            <Panel className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="font-sans text-[13px] text-ink">{t('limitReached')}</span>
              <a href={upgradeUrl} className="font-sans text-[13px] font-semibold text-flame hover:underline">
                {t('upgrade')}
              </a>
            </Panel>
          )}

          {!loadError && (
            <div className={cn('grid gap-6', rows.length > 0 && 'lg:grid-cols-[340px_minmax(0,1fr)]')}>
              {rows.length > 0 && (
                <div className="flex flex-col gap-3 min-w-0">
                  {rows.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => {
                        setEditing(null)
                        setConfirmDelete(false)
                        setSelected(r.id)
                      }}
                      className={cn(
                        'text-left flex flex-col gap-1.5 px-4 py-3.5 rounded-[4px] border-[1.5px] bg-paper transition-colors',
                        !editing && r.id === selected ? 'border-ink shadow-[0_2px_0_0_theme(colors.lift)]' : 'border-rule hover:border-ink',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-sans text-[14px] font-semibold text-ink truncate">{r.name}</span>
                        <span className={cn(mono, r.status === 'active' ? 'text-[#2F7D4F]' : '')}>{t(`status.${r.status}`)}</span>
                      </div>
                      <span className="font-sans text-[12px] text-ink-muted">{cadenceText(r.cadence)}</span>
                      <span className="font-sans text-[12px] text-ink-soft">
                        {r.nextDueAt ? t('nextDue', { when: fmt(r.nextDueAt) }) : t('noNextDue')}
                      </span>
                      {r.missedRuns > 0 && (
                        <span className="inline-flex items-center gap-1 font-sans text-[11.5px] font-semibold text-[#B4471B]">
                          <CircleAlert className="w-3 h-3" />
                          {t('missedBadge', { count: r.missedRuns })}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {showForm ? (
                <RoutineForm
                  draft={draft}
                  setDraft={setDraft}
                  accounts={socialAccounts.map((a) => ({ id: a.id, label: accountLabel(a.id) }))}
                  title={editing === 'edit' ? t('form.editTitle') : t('form.createTitle')}
                  saving={saving}
                  onSave={save}
                  onCancel={rows.length > 0 ? () => setEditing(null) : undefined}
                  locale={locale}
                  workspaceId={workspaceId}
                  t={t}
                />
              ) : current ? (
                <div className="flex flex-col gap-5 min-w-0">
                  <Panel>
                    <PanelHeader
                      title={current.name}
                      actions={
                        <div className="flex items-center gap-1.5">
                          <button onClick={startEdit} className={segmentClass(false)}>{t('form.editTitle')}</button>
                          <button onClick={() => void act('toggle')} disabled={busy !== null} className={cn(segmentClass(false), 'inline-flex items-center gap-1.5')}>
                            {current.status === 'active' ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                            {current.status === 'active' ? t('form.pause') : t('form.resume')}
                          </button>
                          <button onClick={() => setConfirmDelete(true)} aria-label={t('form.delete')} className="p-1.5 text-ink-muted hover:text-[#B4471B]">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      }
                    />
                    <div className="flex flex-col gap-3 p-4">
                      {confirmDelete && (
                        <div className="flex items-center justify-between gap-3 px-3 py-2.5 bg-band border border-rule rounded-[4px]">
                          <span className="font-sans text-[12.5px] text-ink">{t('form.confirmDelete')}</span>
                          <div className="flex gap-2 shrink-0">
                            <button onClick={() => setConfirmDelete(false)} className={segmentClass(false)}>{t('form.cancel')}</button>
                            <button onClick={() => void act('delete')} disabled={busy !== null} className={segmentClass(true)}>{t('form.delete')}</button>
                          </div>
                        </div>
                      )}
                      <Row label={t('form.cadence')}>{cadenceText(current.cadence)}</Row>
                      <Row label={t('form.accounts')}>{current.accountIds.map(accountLabel).join(', ')}</Row>
                      <Row label={t('form.mode')}>{t(`modes.${current.mode}`)} · {t('form.maxPosts')}: {current.maxPostsPerRun}</Row>
                      <Row label={t('form.brief')}><span className="whitespace-pre-wrap">{current.brief}</span></Row>
                      <Row label={t('triggers.label')}>{t(`triggers.${current.trigger?.kind ?? 'own_scheduler'}`)}</Row>
                    </div>
                  </Panel>
                  {(current.trigger?.kind ?? 'own_scheduler') === 'own_scheduler' ? (
                    <SetupPanel routine={current} cadence={cadenceText(current.cadence)} t={t} />
                  ) : (
                    <TriggerSetupPanel routine={current} t={t} />
                  )}
                  <RunsPanel routine={current} fmt={fmt} t={t} />
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  )
}

type T = ReturnType<typeof useTranslations>

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[160px_minmax(0,1fr)]">
      <span className={labelClass}>{label}</span>
      <span className="font-sans text-[13px] text-ink">{children}</span>
    </div>
  )
}

function RoutineForm(props: {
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
}) {
  const { draft, setDraft, accounts, t } = props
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
      <PanelHeader
        title={props.title}
        actions={
          props.onCancel && (
            <button onClick={props.onCancel} aria-label={t('form.cancel')} className="p-1 text-ink-muted hover:text-ink">
              <X className="w-4 h-4" />
            </button>
          )
        }
      />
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

function SetupPanel({ routine, cadence, t }: { routine: PublicRoutine; cadence: string; t: T }) {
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
          {(['claude', 'chatgpt', 'codex'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={segmentClass(tab === k)}>
              {t(`setup.tabs.${k}`)}
            </button>
          ))}
        </div>
        <p className="font-sans text-[13px] leading-[1.55] text-ink">{t(`setup.steps.${tab}`)}</p>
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

function RunsPanel({ routine, fmt, t }: { routine: PublicRoutine; fmt: (iso: string | null) => string; t: T }) {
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
                {run.client && ` · ${t('runs.via', { client: run.client })}`}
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
function TriggerSetupPanel({ routine, t }: { routine: PublicRoutine; t: T }) {
  const [copied, setCopied] = useState(false)
  const kind = routine.trigger.kind as Exclude<RoutineTriggerKind, 'own_scheduler'>
  const prompt = kind === 'chatgpt_events' ? t('triggerSetup.chatgptPrompt', { id: routine.id }) : null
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
        {routine.trigger.tokenLast4 && (
          <span className="font-sans text-[12px] text-ink-muted">{t('triggers.tokenKept', { last4: routine.trigger.tokenLast4 })}</span>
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
