'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CircleCheck,
  Copy,
  ListChecks,
  Loader,
  Lock,
  Pause,
  Plus,
  Power,
  RefreshCw,
  RotateCw,
  Send,
  Trash2,
  Webhook,
  X,
} from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { Panel, AppEmptyState, readoutClass, firmPanelClass, dialogAccentStrip, inputClass } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import { DISABLE_AFTER_CONSECUTIVE_FAILURES, MAX_ENDPOINTS_PER_WORKSPACE, WEBHOOK_EVENT_TYPES } from '@/lib/webhooks/types'

/**
 * Webhooks, its own page in the sidebar's Developer group (antwork.pen
 * "Webhooks v2 · A · First webhook" and "· B · With webhooks", 2026-11-10).
 *
 * With none yet: three steps and one form (URL, name, where it goes, and the
 * events as plain sentences grouped by Posts / Accounts / Autopilot); adding
 * one also sends it a test. With some: one row each (status, events, last
 * delivery, Send test or Turn back on), the open one showing its recent
 * deliveries in words and, beside them, the signing secret and its controls.
 *
 * A webhook belongs to ONE workspace (the one in the URL). The engine is
 * `src/lib/webhooks/endpoints.ts`, shared with `/api/v1/webhooks`. The signing
 * secret is shown once, because it is sealed server-side and never returned
 * again except by making a new one.
 */

interface WebhookRow {
  id: string
  url: string
  events: string[]
  description: string | null
  status: 'active' | 'disabled'
  disabledReason: string | null
  consecutiveFailures: number
  lastDeliveryAt: string | null
  lastStatus: number | null
}

interface DeliveryRow {
  id: string
  type: string
  attempt: number
  ok: boolean
  final: boolean
  status: number | null
  latencyMs: number | null
  error: string | null
  createdAt: string | null
}

type T = ReturnType<typeof useTranslations>
type Action = 'test' | 'toggle' | 'rotate' | 'delete' | 'events'

/** The event picker's groups; every type in `WEBHOOK_EVENT_TYPES` is in exactly one. */
const EVENT_GROUPS: ReadonlyArray<readonly [group: 'posts' | 'accounts' | 'autopilot', types: readonly string[]]> = [
  ['posts', ['post.published', 'post.failed', 'post.scheduled']],
  ['accounts', ['account.needs_reconnect', 'account.disconnected']],
  ['autopilot', ['routine.due']],
]

const DEFAULT_EVENTS = ['post.published', 'post.failed', 'account.needs_reconnect']

/** "Where does it go?": where each tool keeps the URL to paste. */
const DESTINATIONS = ['zapier', 'n8n', 'make', 'server'] as const
type Destination = (typeof DESTINATIONS)[number]

const mono = 'font-mono text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]'
const eventKey = (type: string) => `events.${type.replace('.', '_')}`

export function WebhooksPage({ workspaceId }: { workspaceId: string }) {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('webhooks')

  const [rows, setRows] = useState<WebhookRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [revealed, setRevealed] = useState<{ secret: string; url: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [deliveries, setDeliveries] = useState<Record<string, DeliveryRow[] | undefined>>({})

  const base = `/api/workspace/${workspaceId}/webhooks`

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
      if (!res.ok) throw new Error(typeof data?.error === 'string' ? data.error : `Request failed (${res.status})`)
      return data
    },
    [user, base],
  )

  const load = useCallback(async () => {
    try {
      const data = await call('')
      const list: WebhookRow[] = data.webhooks ?? []
      setRows(list)
      setLoadError(null)
      setOpen(o => (o && list.some(r => r.id === o) ? o : (list[0]?.id ?? null)))
    } catch (error) {
      // error-reporting: log-only — a member without settings rights is refused here, and the page says so.
      setLoadError(error instanceof Error ? error.message : t('actionFailed'))
      setRows([])
    }
  }, [call, t])

  useEffect(() => {
    if (user) void load()
  }, [user, load])

  const loadDeliveries = useCallback(
    async (id: string) => {
      try {
        const data = await call(`/${id}/deliveries`)
        setDeliveries(d => ({ ...d, [id]: data.deliveries ?? [] }))
      } catch (error) {
        reportHandledError(error, 'ui.webhooks.deliveries')
        setDeliveries(d => ({ ...d, [id]: [] }))
      }
    },
    [call],
  )

  useEffect(() => {
    if (open && deliveries[open] === undefined) void loadDeliveries(open)
  }, [open, deliveries, loadDeliveries])

  /** Adds it, then sends it a test so the user sees one arrive before any real event. */
  const create = async (input: { url: string; description: string; events: string[] }) => {
    const data = await call('', {
      method: 'POST',
      body: JSON.stringify({ url: input.url, events: input.events, description: input.description || undefined }),
    })
    setRevealed({ secret: data.secret, url: data.webhook.url })
    setAdding(false)
    setOpen(data.webhook.id)
    await load()
    try {
      await call(`/${data.webhook.id}/test`, { method: 'POST' })
      toast.success(t('testQueued'))
      setTimeout(() => void loadDeliveries(data.webhook.id), 4000)
    } catch (error) {
      // The webhook exists; Send test on its row tries again.
      reportHandledError(error, 'ui.webhooks.first_test')
      toast.error(t('testFailedAfterAdd'))
    }
  }

  const act = async (row: WebhookRow, kind: Action, nextEvents?: string[]) => {
    setBusy(`${row.id}:${kind}`)
    try {
      if (kind === 'test') {
        await call(`/${row.id}/test`, { method: 'POST' })
        toast.success(t('testQueued'))
        // The ping is delivered by the queue, a moment later.
        setOpen(row.id)
        setTimeout(() => void loadDeliveries(row.id), 4000)
      } else if (kind === 'toggle') {
        await call(`/${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: row.status === 'active' ? 'disabled' : 'active' }) })
        await load()
      } else if (kind === 'events') {
        setRows(rs => rs?.map(r => (r.id === row.id ? { ...r, events: nextEvents ?? r.events } : r)) ?? rs)
        await call(`/${row.id}`, { method: 'PATCH', body: JSON.stringify({ events: nextEvents }) })
      } else if (kind === 'rotate') {
        const data = await call(`/${row.id}/rotate-secret`, { method: 'POST' })
        setRevealed({ secret: data.secret, url: row.url })
      } else {
        await call(`/${row.id}`, { method: 'DELETE' })
        await load()
      }
    } catch (error) {
      reportHandledError(error, `ui.webhooks.${kind}`)
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
      if (kind === 'events') await load()
    } finally {
      setBusy(null)
    }
  }

  if (authLoading || rows === null) return <BrandedLoading />

  const full = rows.length >= MAX_ENDPOINTS_PER_WORKSPACE
  const empty = rows.length === 0

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={t('eyebrow')}
          title={t('title')}
          description={t('subtitle')}
          actions={
            <div className="flex items-center gap-2.5">
              <Link
                href="/docs/api/webhooks"
                className="inline-flex items-center gap-2 px-[13px] py-[9px] bg-paper border-[1.5px] border-ink rounded-[6px] font-sans text-[13px] font-semibold text-ink hover:bg-band transition-colors"
              >
                <BookOpen className="w-[14px] h-[14px] shrink-0" />
                {t('docs')}
              </Link>
              {!empty && !loadError && (
                <RaisedButton
                  variant="primary"
                  onClick={() => setAdding(true)}
                  disabled={full || adding}
                  title={full ? t('full', { max: MAX_ENDPOINTS_PER_WORKSPACE }) : undefined}
                  className="gap-2 px-4 py-2.5 rounded-[6px] font-sans text-[13px] font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {t('add')}
                </RaisedButton>
              )}
            </div>
          }
        />
      </div>

      <div className="flex-1 min-h-0 overflow-auto px-4 sm:px-6 md:px-10 pb-10">
        <div className="flex flex-col gap-6 pt-6 max-w-[1120px]">
          {loadError && (
            <Panel>
              <AppEmptyState icon={Webhook} title={t('refusedTitle')} description={loadError} />
            </Panel>
          )}

          {revealed && <SecretReveal revealed={revealed} onDismiss={() => setRevealed(null)} t={t} />}

          {!loadError && empty && <HowItWorks t={t} />}

          {!loadError && (empty || adding) && (
            <AddWebhookCard first={empty} onCreate={create} onCancel={empty ? undefined : () => setAdding(false)} t={t} />
          )}

          {!loadError && !empty && (
            <div className="flex flex-col gap-3">
              <span className={mono}>{t('count', { count: rows.length, max: MAX_ENDPOINTS_PER_WORKSPACE })}</span>
              {rows.map(row => (
                <WebhookCard
                  key={row.id}
                  row={row}
                  open={open === row.id}
                  onToggleOpen={() => setOpen(o => (o === row.id ? null : row.id))}
                  deliveries={deliveries[row.id]}
                  busy={busy}
                  onAct={(kind, next) => void act(row, kind, next)}
                  onRefresh={() => void loadDeliveries(row.id)}
                  t={t}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  )
}

function HowItWorks({ t }: { t: T }) {
  return (
    <ol className="grid gap-3 md:grid-cols-3">
      {(['paste', 'pick', 'test'] as const).map((step, i) => (
        <li key={step} className="flex flex-col gap-1.5 px-[18px] py-4 rounded-[8px] bg-band">
          <span className="flex items-center gap-2.5">
            <span className="flex items-center justify-center w-[22px] h-[22px] rounded-full bg-flame font-mono text-[11px] font-bold text-white">
              {i + 1}
            </span>
            <span className="font-sans text-[14px] font-semibold text-ink">{t(`steps.${step}.title`)}</span>
          </span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-soft">{t(`steps.${step}.body`)}</span>
        </li>
      ))}
    </ol>
  )
}

function AddWebhookCard({
  first,
  onCreate,
  onCancel,
  t,
}: {
  first: boolean
  onCreate: (input: { url: string; description: string; events: string[] }) => Promise<void>
  onCancel?: () => void
  t: T
}) {
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [events, setEvents] = useState<string[]>(DEFAULT_EVENTS)
  const [destination, setDestination] = useState<Destination | null>(null)
  const [creating, setCreating] = useState(false)

  const submit = async () => {
    if (!url.trim() || events.length === 0) return
    setCreating(true)
    try {
      await onCreate({ url: url.trim(), description: description.trim(), events })
    } catch (error) {
      // error-reporting: log-only — a refused URL or event list is shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('createFailed'))
    } finally {
      setCreating(false)
    }
  }

  const pickDestination = (d: Destination) => {
    setDestination(d)
    if (!description.trim() && d !== 'server') setDescription(t(`where.${d}.label`))
  }

  return (
    <section className="flex flex-col overflow-hidden rounded-[10px] border border-rule bg-white">
      <div className="flex items-center justify-between gap-3 px-6 py-[18px] border-b border-rule">
        <h2 className="font-sans text-[16px] font-bold text-ink">{first ? t('create.firstTitle') : t('create.title')}</h2>
        {onCancel ? (
          <button onClick={onCancel} aria-label={t('create.cancel')} title={t('create.cancel')} className="p-1 text-ink-muted hover:text-ink">
            <X className="w-4 h-4" />
          </button>
        ) : (
          <span className={mono}>{t('create.limit', { max: MAX_ENDPOINTS_PER_WORKSPACE })}</span>
        )}
      </div>

      <div className="grid gap-8 p-6 md:grid-cols-2 md:gap-10">
        <div className="flex flex-col gap-[18px] min-w-0">
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="webhook-url" className="font-sans text-[13px] font-semibold text-ink">{t('create.url')}</label>
            <input
              id="webhook-url"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://hooks.zapier.com/hooks/catch/…"
              maxLength={2048}
              autoFocus={!first}
              className={cn(inputClass, 'font-mono text-[12.5px]')}
            />
            <span className="font-sans text-[12px] text-ink-muted">{t('create.urlHint')}</span>
          </div>
          <div className="flex flex-col gap-[7px]">
            <label htmlFor="webhook-description" className="font-sans text-[13px] font-semibold text-ink">{t('create.description')}</label>
            <input
              id="webhook-description"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={t('create.descriptionPlaceholder')}
              maxLength={200}
              className={inputClass}
            />
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-sans text-[13px] font-semibold text-ink">{t('where.title')}</span>
            <div className="flex flex-wrap gap-2">
              {DESTINATIONS.map(d => (
                <button
                  key={d}
                  type="button"
                  onClick={() => pickDestination(d)}
                  aria-pressed={destination === d}
                  className={cn(
                    'px-3 py-[7px] rounded-full border font-sans text-[12.5px] transition-colors',
                    destination === d ? 'border-ink bg-ink text-white' : 'border-rule bg-paper text-ink hover:border-ink',
                  )}
                >
                  {t(`where.${d}.label`)}
                </button>
              ))}
            </div>
            <span className="font-sans text-[12px] leading-[1.5] text-ink-muted">
              {destination ? t(`where.${destination}.hint`) : t('where.hint')}
            </span>
          </div>
        </div>

        <fieldset className="flex flex-col gap-3 min-w-0">
          <legend className="pb-3 font-sans text-[13px] font-semibold text-ink">{t('create.events')}</legend>
          <EventPicker value={events} onChange={setEvents} t={t} />
        </fieldset>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-rule bg-band">
        <span className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
          <RotateCw className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
          {t('create.retryNote', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })}
        </span>
        <RaisedButton
          variant="primary"
          onClick={() => void submit()}
          disabled={creating || !url.trim() || events.length === 0}
          className="gap-2 px-4 py-2.5 rounded-[6px] font-sans text-[13px] font-semibold"
        >
          {creating ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          {t('create.button')}
        </RaisedButton>
      </div>
    </section>
  )
}

function EventPicker({ value, onChange, disabled, t }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean; t: T }) {
  return (
    <div className="flex flex-col gap-3">
      {EVENT_GROUPS.map(([group, types]) => (
        <div key={group} className="flex flex-col gap-1.5">
          <span className={mono}>{t(`groups.${group}`)}</span>
          {types.map(type => {
            const on = value.includes(type)
            return (
              <label
                key={type}
                className={cn(
                  'flex items-center gap-2.5 px-3 py-[9px] rounded-[6px] border cursor-pointer transition-colors',
                  on ? 'border-flame bg-flame-tint' : 'border-rule bg-paper hover:border-[#C9C3B8]',
                  disabled && 'cursor-wait opacity-70',
                )}
              >
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-[#FF6D1F] shrink-0"
                  checked={on}
                  disabled={disabled}
                  onChange={e => onChange(e.target.checked ? [...value, type] : value.filter(x => x !== type))}
                />
                <span className="flex-1 min-w-0 font-sans text-[13px] text-ink">{t(eventKey(type))}</span>
                <code className="hidden sm:inline font-mono text-[10.5px] text-[#8C857D] truncate">{type}</code>
              </label>
            )
          })}
        </div>
      ))}
    </div>
  )
}

function SecretReveal({ revealed, onDismiss, t }: { revealed: { secret: string; url: string }; onDismiss: () => void; t: T }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    await navigator.clipboard.writeText(revealed.secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className={firmPanelClass('shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden bg-flame-tint')}>
      <div className={dialogAccentStrip} />
      <div className="flex flex-col gap-3 p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <Lock className="w-4 h-4 text-flame shrink-0" />
            <span className="font-sans text-[15px] font-semibold text-ink">{t('reveal.title')}</span>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">{t('reveal.eyebrow')}</span>
          </div>
          <button onClick={onDismiss} aria-label={t('reveal.dismiss')} title={t('reveal.dismiss')} className="p-1 text-ink-muted hover:text-ink">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <code className={readoutClass('flex-1 bg-paper font-mono text-[12.5px] break-all')}>{revealed.secret}</code>
          <RaisedButton onClick={() => void copy()} variant="primary" className="shrink-0 gap-2">
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {copied ? t('reveal.copied') : t('reveal.copy')}
          </RaisedButton>
        </div>
        <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">{t('reveal.body', { url: revealed.url })}</p>
      </div>
    </div>
  )
}

function WebhookCard({
  row,
  open,
  onToggleOpen,
  deliveries,
  busy,
  onAct,
  onRefresh,
  t,
}: {
  row: WebhookRow
  open: boolean
  onToggleOpen: () => void
  deliveries: DeliveryRow[] | undefined
  busy: string | null
  onAct: (kind: Action, next?: string[]) => void
  onRefresh: () => void
  t: T
}) {
  const on = row.status === 'active'
  const is = (k: string) => busy === `${row.id}:${k}`
  const failing = on && row.lastStatus !== null && (row.lastStatus < 200 || row.lastStatus >= 300)
  const allEvents = WEBHOOK_EVENT_TYPES.every(type => row.events.includes(type))

  const last = !on
    ? {
        tone: 'bad' as const,
        title: t('row.paused'),
        sub: row.disabledReason === 'consecutive_failures' ? t('row.pausedFailures', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES }) : t('row.pausedByYou'),
      }
    : row.lastDeliveryAt
      ? {
          tone: failing ? ('bad' as const) : ('ok' as const),
          title: failing ? t('row.failing', { status: row.lastStatus ?? '—' }) : t('row.delivered'),
          sub: ago(row.lastDeliveryAt, t),
        }
      : { tone: 'none' as const, title: t('row.nothingYet'), sub: t('row.nothingYetHint') }

  return (
    <article
      className={cn(
        'flex flex-col overflow-hidden rounded-[10px] bg-white transition-colors',
        open ? 'border-[1.5px] border-ink' : 'border border-rule',
      )}
    >
      <div className="flex flex-col gap-4 px-[22px] py-[18px] md:flex-row md:items-center md:gap-5">
        <button type="button" onClick={onToggleOpen} aria-expanded={open} className="flex flex-col gap-1.5 flex-1 min-w-0 text-left">
          <span className="flex items-center gap-2.5 min-w-0">
            <span className={cn('font-sans text-[15px] font-semibold truncate', on ? 'text-ink' : 'text-ink-muted')}>
              {row.description || hostOf(row.url)}
            </span>
            <span className={cn('inline-flex items-center gap-1.5 px-[9px] py-1 rounded-full shrink-0', on ? 'bg-[#E8F3EC]' : 'bg-[#FBEAE8]')}>
              <span className={cn('w-1.5 h-1.5 rounded-full', on ? 'bg-ok' : 'bg-danger')} aria-hidden />
              <span className={cn('font-mono text-[10px] font-semibold uppercase tracking-[0.08em]', on ? 'text-ok' : 'text-danger')}>
                {on ? t('status.on') : t('status.paused')}
              </span>
            </span>
          </span>
          <code className="font-mono text-[12px] text-ink-soft truncate">{row.url}</code>
          <span className="flex flex-wrap gap-1.5">
            {(allEvents ? [t('row.allEvents')] : row.events.map(type => t(eventKey(type)))).map(label => (
              <span key={label} className="px-2 py-1 rounded-[4px] bg-band font-sans text-[12px] text-ink-soft">
                {label}
              </span>
            ))}
          </span>
        </button>

        <div className="flex flex-col gap-1 md:items-end shrink-0">
          <span className={cn('flex items-center gap-1.5 font-sans text-[13px]', last.tone === 'bad' ? 'text-danger' : 'text-ink')}>
            {last.tone === 'ok' && <CircleCheck className="w-3.5 h-3.5 text-ok" />}
            {last.tone === 'bad' && <CircleAlert className="w-3.5 h-3.5" />}
            {last.title}
          </span>
          <span className="font-sans text-[12px] text-ink-muted">{last.sub}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {on ? (
            <button
              type="button"
              onClick={() => onAct('test')}
              disabled={is('test')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] border border-rule bg-paper font-sans text-[12.5px] font-semibold text-ink hover:border-ink disabled:opacity-50"
            >
              {is('test') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              {t('row.test')}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onAct('toggle')}
              disabled={is('toggle')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-[6px] bg-ink font-sans text-[12.5px] font-semibold text-white hover:bg-[#2A2622] disabled:opacity-50"
            >
              {is('toggle') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Power className="w-3.5 h-3.5" />}
              {t('row.turnOn')}
            </button>
          )}
          <button
            type="button"
            onClick={onToggleOpen}
            aria-expanded={open}
            aria-label={open ? t('row.collapse') : t('row.expand')}
            title={open ? t('row.collapse') : t('row.expand')}
            className="flex items-center justify-center w-8 h-8 rounded-[6px] border border-rule text-ink hover:border-ink"
          >
            {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {open && <WebhookDetail row={row} deliveries={deliveries} is={is} onAct={onAct} onRefresh={onRefresh} t={t} />}
    </article>
  )
}

function WebhookDetail({
  row,
  deliveries,
  is,
  onAct,
  onRefresh,
  t,
}: {
  row: WebhookRow
  deliveries: DeliveryRow[] | undefined
  is: (k: string) => boolean
  onAct: (kind: Action, next?: string[]) => void
  onRefresh: () => void
  t: T
}) {
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const on = row.status === 'active'
  const control = 'inline-flex items-center gap-2 font-sans text-[12.5px] font-semibold disabled:opacity-50'

  return (
    <div className="grid border-t border-rule md:grid-cols-[minmax(0,1fr)_300px]">
      <div className="flex flex-col px-[22px] py-[18px] min-w-0">
        {editing ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <span className={mono}>{t('detail.changeEvents')}</span>
              <button onClick={() => setEditing(false)} className="font-sans text-[12.5px] font-semibold text-ink underline underline-offset-2">
                {t('detail.done')}
              </button>
            </div>
            <EventPicker value={row.events} disabled={is('events')} onChange={next => next.length > 0 && onAct('events', next)} t={t} />
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between gap-3 pb-2">
              <span className={mono}>{t('detail.deliveries')}</span>
              <span className="flex items-center gap-3">
                <span className="font-sans text-[12px] text-ink-muted">{t('detail.last30')}</span>
                <button onClick={onRefresh} className="font-sans text-[12px] text-ink-muted underline underline-offset-2 hover:text-ink">
                  {t('detail.refresh')}
                </button>
              </span>
            </div>
            {deliveries === undefined ? (
              <Loader className="w-4 h-4 animate-spin text-ink-muted" />
            ) : deliveries.length === 0 ? (
              <p className="py-2 font-sans text-[12.5px] text-ink-muted">{t('detail.noDeliveries')}</p>
            ) : (
              <ul className="flex flex-col">
                {deliveries.map(d => (
                  <DeliveryLine key={d.id} d={d} t={t} />
                ))}
              </ul>
            )}
          </>
        )}
      </div>

      <aside className="flex flex-col gap-5 px-[22px] py-[18px] bg-band border-t border-rule md:border-t-0 md:border-l">
        <div className="flex flex-col gap-2">
          <span className={mono}>{t('secret.title')}</span>
          <div className="flex items-center justify-between gap-2 px-2.5 py-[9px] rounded-[6px] border border-rule bg-white font-mono text-[12px] text-ink">
            <span>whsec_••••••••••••</span>
            <Lock className="w-3.5 h-3.5 text-[#8C857D]" />
          </div>
          <p className="font-sans text-[12px] leading-[1.5] text-ink-soft">{t('secret.hint')}</p>
          <button
            onClick={() => onAct('rotate')}
            disabled={is('rotate')}
            className="self-start inline-flex items-center gap-1.5 px-[11px] py-[7px] rounded-[6px] border border-rule bg-white font-sans text-[12.5px] font-semibold text-ink hover:border-ink disabled:opacity-50"
          >
            {is('rotate') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {t('secret.new')}
          </button>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className={mono}>{t('detail.thisWebhook')}</span>
          <button onClick={() => setEditing(e => !e)} className={cn(control, 'text-ink hover:underline underline-offset-2')}>
            <ListChecks className="w-3.5 h-3.5" />
            {t('detail.changeEvents')}
          </button>
          <button onClick={() => onAct('toggle')} disabled={is('toggle')} className={cn(control, 'text-ink hover:underline underline-offset-2')}>
            {is('toggle') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : on ? <Pause className="w-3.5 h-3.5" /> : <Power className="w-3.5 h-3.5" />}
            {on ? t('detail.pause') : t('row.turnOn')}
          </button>
          {confirmDelete ? (
            <span className="flex items-center gap-3">
              <button onClick={() => onAct('delete')} disabled={is('delete')} className={cn(control, 'text-danger')}>
                {is('delete') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                {t('detail.confirmDelete')}
              </button>
              <button onClick={() => setConfirmDelete(false)} className="font-sans text-[12px] text-ink-muted underline underline-offset-2">
                {t('create.cancel')}
              </button>
            </span>
          ) : (
            <button onClick={() => setConfirmDelete(true)} className={cn(control, 'text-danger hover:underline underline-offset-2')}>
              <Trash2 className="w-3.5 h-3.5" />
              {t('detail.delete')}
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}

function DeliveryLine({ d, t }: { d: DeliveryRow; t: T }) {
  const tone = d.ok ? 'ok' : d.final ? 'fail' : 'retry'
  const answer = d.status !== null ? t('delivery.answered', { status: d.status }) : t('delivery.noAnswer')
  const result =
    tone === 'ok'
      ? d.attempt > 1
        ? t('delivery.deliveredOnTry', { n: d.attempt })
        : t('delivery.delivered')
      : `${answer} · ${tone === 'retry' ? t('delivery.willRetry') : t('delivery.gaveUp')}`
  const label = d.type === 'ping' ? t('delivery.test') : t(eventKey(d.type))
  return (
    <li className="flex items-center gap-3.5 py-2.5 border-b border-rule last:border-b-0">
      {tone === 'ok' ? (
        <CircleCheck className="w-3.5 h-3.5 shrink-0 text-ok" />
      ) : tone === 'retry' ? (
        <RotateCw className="w-3.5 h-3.5 shrink-0 text-flame" />
      ) : (
        <CircleAlert className="w-3.5 h-3.5 shrink-0 text-danger" />
      )}
      <span className="flex flex-col gap-0.5 flex-1 min-w-0">
        <span className="font-sans text-[13px] font-semibold text-ink truncate">{label}</span>
        <code className="font-mono text-[10.5px] text-[#8C857D]">{d.type}</code>
      </span>
      <span
        title={d.error ?? undefined}
        className={cn(
          'hidden sm:block w-[240px] font-sans text-[12.5px] truncate',
          tone === 'ok' ? 'text-ink-soft' : tone === 'retry' ? 'text-[#C2410C]' : 'text-danger',
        )}
      >
        {result}
      </span>
      <span className="w-[110px] text-right font-sans text-[12px] text-ink-muted">{d.createdAt ? formatWhen(d.createdAt) : ''}</span>
    </li>
  )
}

function hostOf(url: string): string {
  try {
    return new URL(url).host
  } catch {
    // error-reporting: log-only — a stored URL always parses; the raw string is the fallback label.
    return url
  }
}

function ago(iso: string, t: T): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (minutes < 1) return t('time.justNow')
  if (minutes < 60) return t('time.minutes', { n: minutes })
  if (minutes < 60 * 24) return t('time.hours', { n: Math.round(minutes / 60) })
  return formatWhen(iso)
}

function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
