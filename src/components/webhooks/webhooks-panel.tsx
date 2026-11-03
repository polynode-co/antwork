'use client'

import { useCallback, useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, ChevronDown, ChevronRight, Copy, Loader, Plus, Power, RefreshCw, Send, Trash2, Webhook } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { SectionHeading } from '@/components/ui/app-page'
import {
  Panel,
  PanelHeader,
  AppEmptyState,
  IconTile,
  rowClass,
  readoutClass,
  firmPanelClass,
  dialogAccentStrip,
  inputClass,
  labelClass,
} from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'

/**
 * Webhooks, on the Developer page under API keys.
 *
 * Unlike a key, a webhook belongs to ONE workspace (the one in the URL): its
 * events are that workspace's posts and accounts. The engine is
 * `src/lib/webhooks/endpoints.ts`, shared with `/api/v1/webhooks`.
 *
 * The signing secret is shown once, in the same loud reveal as a new API key,
 * because it is sealed server-side and never returned again except by
 * rotating it.
 */

const EVENT_TYPES = ['post.scheduled', 'post.published', 'post.failed', 'account.needs_reconnect', 'account.disconnected'] as const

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

export function WebhooksPanel({ workspaceId }: { workspaceId: string }) {
  const { user } = useAuth()
  const t = useTranslations('webhooks')

  const [rows, setRows] = useState<WebhookRow[] | null>(null)
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [events, setEvents] = useState<string[]>(['post.published', 'post.failed'])
  const [creating, setCreating] = useState(false)
  const [revealed, setRevealed] = useState<{ secret: string; url: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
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
      setRows(data.webhooks ?? [])
    } catch (error) {
      reportHandledError(error, 'ui.webhooks.list')
      setRows([])
    }
  }, [call])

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

  const create = async () => {
    if (!url.trim() || events.length === 0) return
    setCreating(true)
    try {
      const data = await call('', { method: 'POST', body: JSON.stringify({ url: url.trim(), events, description: description.trim() || undefined }) })
      setRevealed({ secret: data.secret, url: data.webhook.url })
      setUrl('')
      setDescription('')
      await load()
    } catch (error) {
      // error-reporting: log-only — a refused URL or event list is shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('createFailed'))
    } finally {
      setCreating(false)
    }
  }

  const act = async (row: WebhookRow, kind: 'test' | 'toggle' | 'rotate' | 'delete') => {
    setBusy(`${row.id}:${kind}`)
    try {
      if (kind === 'test') {
        await call(`/${row.id}/test`, { method: 'POST' })
        toast.success(t('testQueued'))
        setOpen(row.id)
        // The ping is delivered by the queue, a moment later.
        setTimeout(() => void loadDeliveries(row.id), 4000)
      } else if (kind === 'toggle') {
        await call(`/${row.id}`, { method: 'PATCH', body: JSON.stringify({ status: row.status === 'active' ? 'disabled' : 'active' }) })
        await load()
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
    } finally {
      setBusy(null)
    }
  }

  const toggleOpen = (id: string) => {
    const next = open === id ? null : id
    setOpen(next)
    if (next && !deliveries[next]) void loadDeliveries(next)
  }

  const copy = async () => {
    if (!revealed) return
    await navigator.clipboard.writeText(revealed.secret)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  if (rows === null) return null

  return (
    <div className="flex flex-col gap-6">
      <SectionHeading eyebrow={t('eyebrow')} title={t('title')} description={t('subtitle')} />

      {revealed && (
        <div className={firmPanelClass('shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden')}>
          <div className={dialogAccentStrip} />
          <div className="flex flex-col gap-3 p-5">
            <SectionHeading eyebrow={t('reveal.eyebrow')} title={t('reveal.title')} description={t('reveal.body', { url: revealed.url })} />
            <div className="flex items-center gap-2">
              <code className={readoutClass('flex-1 font-mono text-[12.5px] break-all')}>{revealed.secret}</code>
              <RaisedButton onClick={copy} variant="neutral" className="shrink-0">
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                {copied ? t('reveal.copied') : t('reveal.copy')}
              </RaisedButton>
            </div>
            <button
              onClick={() => setRevealed(null)}
              className="self-start font-sans text-[12.5px] text-ink-muted underline underline-offset-2 hover:text-ink"
            >
              {t('reveal.dismiss')}
            </button>
          </div>
        </div>
      )}

      <Panel>
        <PanelHeader title={t('create.title')} />
        <div className="flex flex-col gap-3 p-4">
          <p className="font-sans text-[12.5px] leading-[1.55] text-ink-muted">{t('create.body')}</p>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="webhook-url" className={labelClass}>{t('create.url')}</label>
            <input
              id="webhook-url"
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://example.com/antwork-webhook"
              maxLength={2048}
              className={inputClass}
            />
          </div>
          <fieldset className="flex flex-col gap-1.5">
            <legend className={labelClass}>{t('create.events')}</legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
              {EVENT_TYPES.map(type => (
                <label key={type} className="inline-flex items-center gap-2 font-mono text-[12px] text-ink-soft cursor-pointer">
                  <input
                    type="checkbox"
                    checked={events.includes(type)}
                    onChange={e => setEvents(prev => (e.target.checked ? [...prev, type] : prev.filter(x => x !== type)))}
                  />
                  {type}
                </label>
              ))}
            </div>
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="webhook-description" className={labelClass}>{t('create.description')}</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="webhook-description"
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder={t('create.descriptionPlaceholder')}
                maxLength={200}
                className={inputClass}
              />
              <RaisedButton
                variant="primary"
                onClick={() => void create()}
                disabled={creating || !url.trim() || events.length === 0}
                className="shrink-0 gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
              >
                {creating ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {t('create.button')}
              </RaisedButton>
            </div>
          </div>
        </div>
      </Panel>

      <Panel>
        <PanelHeader title={t('list.title')} count={rows.length || undefined} />
        {rows.length === 0 ? (
          <AppEmptyState icon={Webhook} title={t('list.emptyTitle')} description={t('list.emptyBody')} />
        ) : (
          <ul>
            {rows.map(row => (
              <li key={row.id} className="border-b border-rule last:border-b-0">
                <div className={rowClass(cn('border-b-0', row.status === 'disabled' && 'opacity-70'))}>
                  <button onClick={() => toggleOpen(row.id)} aria-label={t('list.deliveries')} className="shrink-0 p-1 text-ink-muted hover:text-ink">
                    {open === row.id ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                  </button>
                  <IconTile icon={Webhook} size="sm" />
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span className="font-mono text-[12.5px] font-semibold text-ink truncate">{row.url}</span>
                    <span className="font-sans text-[12px] text-ink-muted truncate">
                      {row.status === 'disabled'
                        ? row.disabledReason === 'consecutive_failures'
                          ? t('list.disabledFailures')
                          : t('list.disabled')
                        : row.lastDeliveryAt
                          ? t('list.lastDelivery', { status: row.lastStatus ?? '—', date: formatDate(row.lastDeliveryAt) })
                          : t('list.noDeliveries')}
                      {row.description ? ` · ${row.description}` : ''}
                    </span>
                    <span className="font-mono text-[10.5px] text-ink-muted truncate">{row.events.join(' · ')}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <IconButton label={t('list.test')} busy={busy === `${row.id}:test`} onClick={() => void act(row, 'test')} icon={Send} />
                    <IconButton
                      label={row.status === 'active' ? t('list.disable') : t('list.enable')}
                      busy={busy === `${row.id}:toggle`}
                      onClick={() => void act(row, 'toggle')}
                      icon={Power}
                    />
                    <IconButton label={t('list.rotate')} busy={busy === `${row.id}:rotate`} onClick={() => void act(row, 'rotate')} icon={RefreshCw} />
                    {confirmDelete === row.id ? (
                      <button
                        onClick={() => void act(row, 'delete')}
                        disabled={busy === `${row.id}:delete`}
                        className="px-2 py-1 font-sans text-[12px] font-semibold text-danger hover:underline"
                      >
                        {t('list.confirmDelete')}
                      </button>
                    ) : (
                      <IconButton label={t('list.delete')} busy={false} onClick={() => setConfirmDelete(row.id)} icon={Trash2} danger />
                    )}
                  </div>
                </div>
                {open === row.id && <Deliveries rows={deliveries[row.id]} onRefresh={() => void loadDeliveries(row.id)} t={t} />}
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  )
}

function IconButton({
  label,
  busy,
  onClick,
  icon: Icon,
  danger,
}: {
  label: string
  busy: boolean
  onClick: () => void
  icon: typeof Send
  danger?: boolean
}) {
  return (
    <button
      onClick={onClick}
      disabled={busy}
      aria-label={label}
      title={label}
      className={cn('p-2 text-ink-muted hover:bg-band transition-colors disabled:opacity-50', danger ? 'hover:text-danger' : 'hover:text-ink')}
    >
      {busy ? <Loader className="w-4 h-4 animate-spin" /> : <Icon className="w-4 h-4" />}
    </button>
  )
}

function Deliveries({ rows, onRefresh, t }: { rows: DeliveryRow[] | undefined; onRefresh: () => void; t: ReturnType<typeof useTranslations> }) {
  return (
    <div className="px-4 pb-4 pl-14">
      <div className="flex items-center justify-between pb-2">
        <span className={labelClass}>{t('list.deliveries')}</span>
        <button onClick={onRefresh} className="font-sans text-[12px] text-ink-muted underline underline-offset-2 hover:text-ink">
          {t('list.refresh')}
        </button>
      </div>
      {rows === undefined ? (
        <Loader className="w-4 h-4 animate-spin text-ink-muted" />
      ) : rows.length === 0 ? (
        <p className="font-sans text-[12px] text-ink-muted">{t('list.noDeliveries')}</p>
      ) : (
        <table className="w-full font-mono text-[11.5px]">
          <tbody>
            {rows.map(d => (
              <tr key={d.id} className="border-t border-rule">
                <td className={cn('py-1.5 pr-3', d.ok ? 'text-ink' : 'text-danger')}>{d.ok ? '✓' : '✕'} {d.status ?? '—'}</td>
                <td className="py-1.5 pr-3 text-ink-soft">{d.type}</td>
                <td className="py-1.5 pr-3 text-ink-muted">#{d.attempt}{d.final ? '' : ` ${t('list.willRetry')}`}</td>
                <td className="py-1.5 pr-3 text-ink-muted truncate max-w-[220px]">{d.error ?? (d.latencyMs !== null ? `${d.latencyMs} ms` : '')}</td>
                <td className="py-1.5 text-ink-muted text-right whitespace-nowrap">{d.createdAt ? formatTime(d.createdAt) : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })
}
