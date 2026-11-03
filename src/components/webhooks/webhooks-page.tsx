'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { BookOpen, Check, CircleAlert, CircleCheck, Copy, Loader, Lock, Plus, RefreshCw, Send, Trash2, Webhook, X } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import {
  Panel,
  PanelHeader,
  AppEmptyState,
  readoutClass,
  firmPanelClass,
  dialogAccentStrip,
  inputClass,
  labelClass,
} from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import { MAX_DELIVERY_ATTEMPTS, MAX_ENDPOINTS_PER_WORKSPACE, WEBHOOK_EVENT_TYPES } from '@/lib/webhooks/types'

/**
 * Webhooks, its own page in the sidebar's Developer group (antwork.pen
 * "App - Webhooks (developer nav, 2026-11-03)"): the workspace's endpoints on
 * the left, the selected one on the right with its events, signing secret and
 * delivery log.
 *
 * Unlike a key, a webhook belongs to ONE workspace (the one in the URL): its
 * events are that workspace's posts and accounts. The engine is
 * `src/lib/webhooks/endpoints.ts`, shared with `/api/v1/webhooks`.
 *
 * The signing secret is shown once, in the same loud reveal as a new API key,
 * because it is sealed server-side and never returned again except by
 * rotating it.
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

const mono = 'font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]'

export function WebhooksPage({ workspaceId }: { workspaceId: string }) {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('webhooks')

  const [rows, setRows] = useState<WebhookRow[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [events, setEvents] = useState<string[]>(['post.published', 'post.failed'])
  const [creating, setCreating] = useState(false)
  const [revealed, setRevealed] = useState<{ secret: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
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
      setSelected(s => (s && list.some(r => r.id === s) ? s : (list[0]?.id ?? null)))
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
    if (selected && deliveries[selected] === undefined) void loadDeliveries(selected)
  }, [selected, deliveries, loadDeliveries])

  const create = async () => {
    if (!url.trim() || events.length === 0) return
    setCreating(true)
    try {
      const data = await call('', { method: 'POST', body: JSON.stringify({ url: url.trim(), events, description: description.trim() || undefined }) })
      setRevealed({ secret: data.secret, url: data.webhook.url })
      setUrl('')
      setDescription('')
      setAdding(false)
      setSelected(data.webhook.id)
      await load()
    } catch (error) {
      // error-reporting: log-only — a refused URL or event list is shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('createFailed'))
    } finally {
      setCreating(false)
    }
  }

  const act = async (row: WebhookRow, kind: 'test' | 'toggle' | 'rotate' | 'delete' | 'events', nextEvents?: string[]) => {
    setBusy(`${row.id}:${kind}`)
    try {
      if (kind === 'test') {
        await call(`/${row.id}/test`, { method: 'POST' })
        toast.success(t('testQueued'))
        // The ping is delivered by the queue, a moment later.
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
        setConfirmDelete(null)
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

  const copy = async () => {
    if (!revealed) return
    await navigator.clipboard.writeText(revealed.secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (authLoading || rows === null) return <BrandedLoading />

  const full = rows.length >= MAX_ENDPOINTS_PER_WORKSPACE
  const current = rows.find(r => r.id === selected) ?? null
  const showForm = !loadError && (adding || rows.length === 0)

  return (
    <PageShell bleed>
      <div className="shrink-0 px-4 sm:px-6 md:px-10 pt-6 md:pt-8">
        <PageHeader
          look="landing"
          eyebrow={rows.length === 0 ? t('eyebrow') : t('countChip', { count: rows.length, max: MAX_ENDPOINTS_PER_WORKSPACE })}
          title={t('title')}
          description={t('subtitle')}
          actions={
            <div className="flex items-center gap-2.5">
              <Link
                href="/docs/api/webhooks"
                className="inline-flex items-center gap-2 px-[13px] py-[9px] bg-paper border border-rule rounded-[4px] font-sans text-[13px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
              >
                <BookOpen className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
                {t('docs')}
              </Link>
              {rows.length > 0 && (
                <RaisedButton
                  variant="primary"
                  onClick={() => setAdding(true)}
                  disabled={full}
                  className="gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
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
        <div className="flex flex-col gap-5 pt-6 max-w-[1180px]">
          {loadError && (
            <Panel>
              <AppEmptyState icon={Webhook} title={t('refusedTitle')} description={loadError} />
            </Panel>
          )}

          {revealed && (
            <div className={firmPanelClass('shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden bg-flame-tint')}>
              <div className={dialogAccentStrip} />
              <div className="flex flex-col gap-3 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Lock className="w-4 h-4 text-flame shrink-0" />
                    <span className="font-sans text-[15px] font-semibold text-ink">{t('reveal.title')}</span>
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-flame">{t('reveal.eyebrow')}</span>
                  </div>
                  <button
                    onClick={() => setRevealed(null)}
                    aria-label={t('reveal.dismiss')}
                    title={t('reveal.dismiss')}
                    className="p-1 text-ink-muted hover:text-ink"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <code className={readoutClass('flex-1 bg-paper font-mono text-[12.5px] break-all')}>{revealed.secret}</code>
                  <RaisedButton onClick={copy} variant="primary" className="shrink-0 gap-2">
                    {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {copied ? t('reveal.copied') : t('reveal.copy')}
                  </RaisedButton>
                </div>
                <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">{t('reveal.body', { url: revealed.url })}</p>
              </div>
            </div>
          )}

          {!loadError && (
            <div className={cn('grid gap-6', rows.length > 0 && 'lg:grid-cols-[360px_minmax(0,1fr)]')}>
              {rows.length > 0 && (
                <div className="flex flex-col gap-3 min-w-0">
                  {rows.map(row => (
                    <EndpointCard
                      key={row.id}
                      row={row}
                      selected={!adding && row.id === selected}
                      onSelect={() => {
                        setAdding(false)
                        setConfirmDelete(null)
                        setSelected(row.id)
                      }}
                      onEnable={() => void act(row, 'toggle')}
                      t={t}
                    />
                  ))}
                  {!full && (
                    <button
                      onClick={() => setAdding(true)}
                      className={cn(
                        'flex items-center justify-center gap-2 px-4 py-3.5 rounded-[4px] border-[1.5px] border-dashed font-sans text-[13px] transition-colors',
                        adding ? 'border-ink text-ink bg-band' : 'border-[#D8D3C9] text-ink-muted hover:border-ink hover:text-ink',
                      )}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {t('addSlot', { left: MAX_ENDPOINTS_PER_WORKSPACE - rows.length })}
                    </button>
                  )}
                </div>
              )}

              {showForm ? (
                <Panel className="self-start">
                  <PanelHeader
                    title={t('create.title')}
                    actions={
                      rows.length > 0 && (
                        <button onClick={() => setAdding(false)} aria-label={t('create.cancel')} className="p-1 text-ink-muted hover:text-ink">
                          <X className="w-4 h-4" />
                        </button>
                      )
                    }
                  />
                  <div className="flex flex-col gap-4 p-4">
                    <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">{t('create.body')}</p>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="webhook-url" className={labelClass}>{t('create.url')}</label>
                      <input
                        id="webhook-url"
                        value={url}
                        onChange={e => setUrl(e.target.value)}
                        placeholder="https://example.com/antwork-webhook"
                        maxLength={2048}
                        autoFocus={adding}
                        className={inputClass}
                      />
                    </div>
                    <fieldset className="flex flex-col gap-2">
                      <legend className={cn(labelClass, 'pb-1.5')}>{t('create.events')}</legend>
                      <EventChecklist
                        value={events}
                        onChange={setEvents}
                        t={t}
                      />
                    </fieldset>
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="webhook-description" className={labelClass}>{t('create.description')}</label>
                      <input
                        id="webhook-description"
                        value={description}
                        onChange={e => setDescription(e.target.value)}
                        placeholder={t('create.descriptionPlaceholder')}
                        maxLength={200}
                        className={inputClass}
                      />
                    </div>
                    <RaisedButton
                      variant="primary"
                      onClick={() => void create()}
                      disabled={creating || !url.trim() || events.length === 0}
                      className="self-start gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
                    >
                      {creating ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                      {t('create.button')}
                    </RaisedButton>
                  </div>
                </Panel>
              ) : (
                current && (
                  <EndpointDetail
                    row={current}
                    deliveries={deliveries[current.id]}
                    busy={busy}
                    confirmDelete={confirmDelete === current.id}
                    onAct={(kind, next) => void act(current, kind, next)}
                    onAskDelete={() => setConfirmDelete(current.id)}
                    onRefresh={() => void loadDeliveries(current.id)}
                    t={t}
                  />
                )
              )}
            </div>
          )}
        </div>
      </div>
    </PageShell>
  )
}

type T = ReturnType<typeof useTranslations>

function EventChecklist({ value, onChange, disabled, t }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean; t: T }) {
  return (
    <div className="flex flex-col gap-2">
      {WEBHOOK_EVENT_TYPES.map(type => {
        const on = value.includes(type)
        return (
          <label key={type} className={cn('flex items-center gap-2.5 cursor-pointer', disabled && 'cursor-wait opacity-70')}>
            <input
              type="checkbox"
              className="w-4 h-4 accent-[#FF6D1F] shrink-0"
              checked={on}
              disabled={disabled}
              onChange={e => onChange(e.target.checked ? [...value, type] : value.filter(x => x !== type))}
            />
            <code className={cn('font-mono text-[12px]', on ? 'text-ink' : 'text-ink-muted')}>{type}</code>
            <span className="font-sans text-[12px] text-ink-muted truncate">{t(`events.${type.replace('.', '_')}`)}</span>
          </label>
        )
      })}
    </div>
  )
}

function EndpointCard({ row, selected, onSelect, onEnable, t }: { row: WebhookRow; selected: boolean; onSelect: () => void; onEnable: () => void; t: T }) {
  const on = row.status === 'active'
  const meta = !on
    ? row.disabledReason === 'consecutive_failures'
      ? t('list.disabledFailures')
      : t('list.disabled')
    : row.lastDeliveryAt
      ? t('list.lastDelivery', { status: row.lastStatus ?? '—', date: formatDate(row.lastDeliveryAt) })
      : t('list.noDeliveries')
  const healthy = on && (row.lastStatus === null || (row.lastStatus >= 200 && row.lastStatus < 300))
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onSelect()}
      aria-pressed={selected}
      className={cn(
        'flex flex-col gap-2 px-4 py-3.5 rounded-[4px] text-left cursor-pointer transition-colors',
        selected ? 'bg-paper border-[1.5px] border-ink shadow-[0_2px_0_0_theme(colors.lift)]' : 'bg-band border border-rule hover:border-ink',
      )}
    >
      <span className="flex items-center justify-between gap-3">
        <span className={cn('font-sans text-[14px] font-semibold truncate', on ? 'text-ink' : 'text-ink-muted')}>
          {row.description || hostOf(row.url)}
        </span>
        <span className={cn('inline-flex items-center gap-1.5 px-2 py-[3px] rounded-[3px] shrink-0', on ? 'bg-[#EEF6F0]' : 'bg-[#FBEDED]')}>
          <span className={cn('w-1.5 h-1.5 rounded-full', on ? 'bg-ok' : 'bg-danger')} aria-hidden />
          <span className={cn('font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em]', on ? 'text-ok' : 'text-danger')}>
            {on ? t('status.active') : t('status.disabled')}
          </span>
        </span>
      </span>
      <code className="font-mono text-[11px] text-ink-soft truncate">{row.url.replace(/^https:\/\//, '')}</code>
      <span className="flex items-start gap-1.5 font-sans text-[12px] text-ink-muted">
        {healthy ? (
          <CircleCheck className="w-3 h-3 mt-[2px] shrink-0 text-ok" />
        ) : (
          <CircleAlert className="w-3 h-3 mt-[2px] shrink-0 text-danger" />
        )}
        <span>
          {meta}
          {on && ` · ${t('list.eventCount', { count: row.events.length })}`}
        </span>
      </span>
      {!on && (
        <button
          onClick={e => {
            e.stopPropagation()
            onEnable()
          }}
          className="self-start font-sans text-[12px] font-semibold text-flame hover:underline underline-offset-2"
        >
          {t('list.enable')} →
        </button>
      )}
    </div>
  )
}

function EndpointDetail({
  row,
  deliveries,
  busy,
  confirmDelete,
  onAct,
  onAskDelete,
  onRefresh,
  t,
}: {
  row: WebhookRow
  deliveries: DeliveryRow[] | undefined
  busy: string | null
  confirmDelete: boolean
  onAct: (kind: 'test' | 'toggle' | 'rotate' | 'delete' | 'events', next?: string[]) => void
  onAskDelete: () => void
  onRefresh: () => void
  t: T
}) {
  const on = row.status === 'active'
  const is = (k: string) => busy === `${row.id}:${k}`
  const ghost = 'inline-flex items-center gap-2 px-3 py-2 rounded-[4px] bg-paper border-[1.5px] font-sans text-[13px] font-semibold transition-colors disabled:opacity-50'
  return (
    <div className={firmPanelClass('shadow-[0_2px_0_0_theme(colors.lift)] min-w-0 overflow-hidden')}>
      <div className="flex flex-col gap-3 px-5 py-4 border-b border-rule">
        <div className="flex items-start justify-between gap-4">
          <div className="flex flex-col gap-1 min-w-0">
            <h2 className="font-sans text-[18px] font-semibold text-ink truncate">{row.description || hostOf(row.url)}</h2>
            <code className="font-mono text-[12px] text-ink-soft break-all">{row.url}</code>
          </div>
          <button
            role="switch"
            aria-checked={on}
            onClick={() => onAct('toggle')}
            disabled={is('toggle')}
            className="flex items-center gap-2 shrink-0 font-sans text-[13px] font-semibold text-ink disabled:opacity-60"
          >
            {on ? t('switch.on') : t('switch.off')}
            <span className={cn('relative w-9 h-5 rounded-full border-[1.5px] border-ink transition-colors', on ? 'bg-flame' : 'bg-band')}>
              <span className={cn('absolute top-[2px] w-3 h-3 rounded-full transition-all', on ? 'left-[18px] bg-white' : 'left-[2px] bg-[#8C857D]')} />
            </span>
          </button>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button onClick={() => onAct('test')} disabled={is('test') || !on} className={cn(ghost, 'border-[#D8D3C9] text-ink hover:border-ink')}>
            {is('test') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {t('list.test')}
          </button>
          {confirmDelete ? (
            <button onClick={() => onAct('delete')} disabled={is('delete')} className={cn(ghost, 'border-danger bg-[#FBEDED] text-danger')}>
              {is('delete') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              {t('list.confirmDelete')}
            </button>
          ) : (
            <button onClick={onAskDelete} className={cn(ghost, 'border-[#E5A497] text-danger hover:border-danger')}>
              <Trash2 className="w-3.5 h-3.5" />
              {t('list.delete')}
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-6 px-5 py-4 border-b border-rule md:grid-cols-[minmax(0,1fr)_260px]">
        <div className="flex flex-col gap-2.5 min-w-0">
          <span className={mono}>{t('create.events')}</span>
          <EventChecklist
            value={row.events}
            disabled={is('events')}
            onChange={next => next.length > 0 && onAct('events', next)}
            t={t}
          />
        </div>
        <div className="flex flex-col gap-2.5">
          <span className={mono}>{t('secret.title')}</span>
          <div className={readoutClass('flex items-center justify-between gap-2 font-mono text-[12px] text-ink-soft')}>
            <span>whsec_••••••••••••••••</span>
            <Lock className="w-3.5 h-3.5 text-[#8C857D]" />
          </div>
          <p className="font-sans text-[12px] leading-[1.45] text-ink-muted">{t('secret.hint')}</p>
          <button onClick={() => onAct('rotate')} disabled={is('rotate')} className={cn(ghost, 'self-start border-[#D8D3C9] text-ink hover:border-ink')}>
            {is('rotate') ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {t('list.rotate')}
          </button>
        </div>
      </div>

      <div className="flex flex-col">
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-2.5">
          <span className={mono}>{t('list.deliveries')}</span>
          <span className="flex items-center gap-3">
            <span className="hidden sm:inline font-sans text-[12px] text-ink-muted">{t('deliveries.retryNote', { max: MAX_DELIVERY_ATTEMPTS })}</span>
            <button onClick={onRefresh} className="font-sans text-[12px] text-ink-muted underline underline-offset-2 hover:text-ink">
              {t('list.refresh')}
            </button>
          </span>
        </div>
        {deliveries === undefined ? (
          <div className="px-5 pb-5">
            <Loader className="w-4 h-4 animate-spin text-ink-muted" />
          </div>
        ) : deliveries.length === 0 ? (
          <p className="px-5 pb-5 font-sans text-[12.5px] text-ink-muted">{t('list.noDeliveries')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px]">
              <thead>
                <tr className="bg-band border-y border-rule">
                  {[t('deliveries.event'), t('deliveries.response'), t('deliveries.attempt'), t('deliveries.time'), t('deliveries.when')].map(h => (
                    <th key={h} className={cn(mono, 'text-left font-semibold px-5 py-2 first:pl-5')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {deliveries.map(d => {
                  const tone = d.ok ? 'ok' : d.final ? 'fail' : 'retry'
                  return (
                    <tr key={d.id} className="border-b border-rule last:border-b-0">
                      <td className="px-5 py-2.5 font-mono text-[12px] text-ink whitespace-nowrap">{d.type}</td>
                      <td className="px-5 py-2.5">
                        <span className="flex items-center gap-2 whitespace-nowrap">
                          <span
                            className={cn(
                              'px-1.5 py-[1px] rounded-[3px] font-mono text-[11px] font-semibold',
                              tone === 'ok' && 'bg-[#EEF6F0] text-ok',
                              tone === 'retry' && 'bg-flame-tint text-flame',
                              tone === 'fail' && 'bg-[#FBEDED] text-danger',
                            )}
                            title={d.error ?? undefined}
                          >
                            {d.status ?? '—'}
                          </span>
                          {tone !== 'ok' && (
                            <span className={cn('font-sans text-[11.5px]', tone === 'retry' ? 'text-flame' : 'text-danger')}>
                              {tone === 'retry' ? t('deliveries.retrying') : t('deliveries.notRetried')}
                            </span>
                          )}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 font-sans text-[12px] text-ink-soft whitespace-nowrap">
                        {t('deliveries.attemptOf', { n: d.attempt, max: MAX_DELIVERY_ATTEMPTS })}
                      </td>
                      <td className="px-5 py-2.5 font-mono text-[11px] text-ink-muted whitespace-nowrap">
                        {d.latencyMs !== null ? `${d.latencyMs} ms` : '—'}
                      </td>
                      <td className="px-5 py-2.5 font-sans text-[12px] text-ink-muted whitespace-nowrap">
                        {d.createdAt ? formatTime(d.createdAt) : ''}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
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

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}
