'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, CircleCheck, Copy, Info, KeyRound, Loader, Pause, Play, RotateCw, Send, Server, Trash2 } from 'lucide-react'
import { DeveloperDialog, copyText, type CopyState } from '@/components/developer/developer-dialog'
import { monoMeta } from '@/components/developer/developer-header'
import { flatButtonClass } from '@/components/ui/flat-button'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import { DISABLE_AFTER_CONSECUTIVE_FAILURES, MAX_ENDPOINTS_PER_WORKSPACE } from '@/lib/webhooks/types'
import {
  WEBHOOK_EVENT_GROUPS,
  eventMessageKey,
  hostOf,
  isOkStatus,
  webhookHealth,
  webhookName,
  type DeliveryView,
  type WebhookView,
} from '@/lib/webhooks/display'

/**
 * The pieces the Webhooks list and a webhook's own page share: the status
 * label, the event checklist, and the dialogs of antwork.pen v9HYk (add, the
 * test arriving with the secret shown once, delete).
 */

type T = ReturnType<typeof useTranslations>

export const DEFAULT_EVENTS = ['post.failed', 'account.needs_reconnect']

/** "Where does it go?": where each tool keeps the URL to paste. */
export const DESTINATIONS = ['zapier', 'n8n', 'make', 'server'] as const
export type Destination = (typeof DESTINATIONS)[number]

const LOGOS: Record<Exclude<Destination, 'server'>, string> = {
  zapier: '/zapier-logo.png',
  n8n: '/mcp-clients/n8n-logo.png',
  make: '/mcp-clients/make-logo.png',
}

export function DestinationMark({ d, className }: { d: Destination; className?: string }) {
  if (d === 'server') return <Server className={cn('w-4 h-4 text-ink-soft', className)} />
  // eslint-disable-next-line @next/next/no-img-element -- a 16px static brand mark; next/image adds nothing here.
  return <img src={LOGOS[d]} alt="" width={16} height={16} className={cn('w-4 h-4 object-contain', className)} />
}

/** The danger button of the destructive confirms (nL7Wv, v9HYk). */
export const dangerButtonClass = flatButtonClass('neutral', 'sm', 'bg-[#B42318] border-[#B42318] text-white hover:bg-[#9B1C14] hover:border-[#9B1C14]')

/** "On" / "On · failing" / "Paused" with its dot, and the line under it. */
export function WebhookStatus({ row, compact = false, t }: { row: WebhookView; compact?: boolean; t: T }) {
  const health = webhookHealth(row)
  const label =
    health === 'paused' ? t('status.paused') : health === 'failing' ? (compact ? t('status.failingShort') : t('status.failing')) : t('status.on')
  const sub =
    health === 'paused'
      ? row.disabledReason === 'consecutive_failures'
        ? t('status.pausedFailures', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })
        : t('status.pausedByYou')
      : health === 'failing'
        ? row.consecutiveFailures > 0
          ? t('status.failedInRow', { count: row.consecutiveFailures })
          : t('status.lastFailed')
        : health === 'on'
          ? t('status.delivered')
          : t('status.nothingYet')
  return (
    <span className="flex flex-col gap-0.5 min-w-0">
      <span className={cn('flex items-center gap-1.5 font-sans text-[13px]', health === 'failing' ? 'text-[#C2410C]' : 'text-ink')}>
        <span
          className={cn('w-1.5 h-1.5 rounded-full shrink-0', health === 'paused' ? 'bg-ink-faint' : health === 'failing' ? 'bg-[#E5484D]' : 'bg-ok')}
          aria-hidden
        />
        {label}
      </span>
      {!compact && <span className="font-sans text-[12px] text-ink-muted">{sub}</span>}
    </span>
  )
}

/** An HTTP status as a small tinted chip: green 2xx, red otherwise, a dash for no answer. */
export function StatusChip({ status }: { status: number | null }) {
  return (
    <span
      className={cn(
        'inline-flex min-w-[30px] justify-center rounded-[3px] px-1.5 py-px font-mono text-[10.5px] tabular-nums',
        status === null ? 'bg-band text-ink-faint' : isOkStatus(status) ? 'bg-[#E8F3EC] text-[#15803D]' : 'bg-[#FDECEC] text-[#B42318]',
      )}
    >
      {status ?? '—'}
    </span>
  )
}

/** The events, as plain sentences grouped by Posts / Accounts / Autopilot, with their codes. */
export function EventPicker({ value, onChange, disabled, t }: { value: string[]; onChange: (next: string[]) => void; disabled?: boolean; t: T }) {
  return (
    <div className="overflow-hidden rounded-[6px] border border-rule">
      {WEBHOOK_EVENT_GROUPS.map(([group, types]) => (
        <div key={group} className="flex flex-col gap-1 px-3 py-2.5 border-b border-rule last:border-b-0">
          <span className={monoMeta}>{t(`groups.${group}`)}</span>
          {types.map(type => {
            const on = value.includes(type)
            return (
              <label key={type} className={cn('flex items-center gap-2.5 py-0.5 cursor-pointer', disabled && 'cursor-wait opacity-70')}>
                <input
                  type="checkbox"
                  className="w-4 h-4 shrink-0 accent-[#1A1A1A]"
                  checked={on}
                  disabled={disabled}
                  onChange={e => onChange(e.target.checked ? [...value, type] : value.filter(x => x !== type))}
                />
                <span className="flex-1 min-w-0 font-sans text-[13px] text-ink">{t(eventMessageKey(type))}</span>
                <code className="hidden sm:inline font-mono text-[10.5px] text-ink-warm truncate">{type}</code>
              </label>
            )
          })}
        </div>
      ))}
      <p className="px-3 py-2 font-sans text-[12px] text-ink-muted">{t('noYouTube')}</p>
    </div>
  )
}

export interface CreatedWebhook {
  webhook: WebhookView
  secret: string
  /** The test `ping`'s event id, or null when it could not be queued. */
  testEventId: string | null
}

/**
 * v9HYk ① then ②: the form, then "Webhook added" with the test arriving and
 * the signing secret, shown this once. The second step cannot be dismissed by
 * Escape or a click outside, only by "I have copied it".
 */
export function AddWebhookDialog({
  open,
  onOpenChange,
  used,
  onCreate,
  loadDeliveries,
  t,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  used: number
  /** Adds it and sends it a test. Throws the server's words when refused. */
  onCreate: (input: { url: string; description: string; events: string[] }) => Promise<CreatedWebhook>
  loadDeliveries: (webhookId: string) => Promise<DeliveryView[]>
  t: T
}) {
  const [url, setUrl] = useState('')
  const [description, setDescription] = useState('')
  const [events, setEvents] = useState<string[]>(DEFAULT_EVENTS)
  const [destination, setDestination] = useState<Destination>('zapier')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CreatedWebhook | null>(null)

  const submit = async () => {
    if (!url.trim() || events.length === 0) return
    setBusy(true)
    try {
      setCreated(await onCreate({ url: url.trim(), description: description.trim(), events }))
    } catch (error) {
      // error-reporting: log-only — a refused URL or event list is shown as the server worded it.
      toast.error(error instanceof Error ? error.message : t('create.failed'))
    } finally {
      setBusy(false)
    }
  }

  if (created) {
    return (
      <SecretDialog
        open={open}
        title={t('added.title')}
        icon={<CircleCheck className="w-4 h-4 text-ok" />}
        secret={created.secret}
        url={created.webhook.url}
        note={destination === 'zapier' ? t('added.zapierNote') : null}
        onDone={() => onOpenChange(false)}
        t={t}
      >
        <TestArrival webhookId={created.webhook.id} eventId={created.testEventId} loadDeliveries={loadDeliveries} t={t} />
      </SecretDialog>
    )
  }

  return (
    <DeveloperDialog
      open={open}
      onOpenChange={onOpenChange}
      className="max-w-[480px]"
      title={t('create.title')}
      eyebrow={<span className="text-ink-warm">{t('create.used', { count: used, max: MAX_ENDPOINTS_PER_WORKSPACE })}</span>}
      closeLabel={t('create.cancel')}
      footer={
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={() => onOpenChange(false)} className={flatButtonClass('neutral')}>
            {t('create.cancel')}
          </button>
          <button type="button" onClick={() => void submit()} disabled={busy || !url.trim() || events.length === 0} className={flatButtonClass('primary')}>
            {busy ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            {t('create.button')}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-2">
        <span className="font-sans text-[13px] font-medium text-ink">{t('where.title')}</span>
        <div className="flex flex-wrap gap-1.5">
          {DESTINATIONS.map(d => (
            <button
              key={d}
              type="button"
              onClick={() => setDestination(d)}
              aria-pressed={destination === d}
              className={cn(
                'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[6px] border font-sans text-[13px] text-ink transition-colors',
                destination === d ? 'border-ink bg-band' : 'border-rule bg-white hover:border-rule-strong',
              )}
            >
              <DestinationMark d={d} />
              {t(`where.${d}.label`)}
            </button>
          ))}
        </div>
        <p className="flex items-start gap-2 rounded-[6px] bg-band px-3 py-2.5 font-sans text-[12.5px] leading-[1.5] text-ink-soft">
          <Info className="w-3.5 h-3.5 mt-0.5 shrink-0 text-ink-warm" />
          {t(`where.${destination}.hint`)}
        </p>
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="flex items-baseline justify-between gap-3">
          <label htmlFor="webhook-url" className="font-sans text-[13px] font-medium text-ink">
            {t('create.url')}
          </label>
          <span className="font-sans text-[11.5px] text-ink-muted">{t('create.urlHint')}</span>
        </span>
        <input
          id="webhook-url"
          value={url}
          onChange={e => setUrl(e.target.value)}
          placeholder="https://hooks.zapier.com/hooks/catch/…"
          maxLength={2048}
          autoFocus
          className="h-9 rounded-[6px] border border-ink bg-white px-3 font-mono text-[12px] text-ink placeholder:text-ink-faint focus:outline-none"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="webhook-description" className="font-sans text-[13px] font-medium text-ink">
          {t('create.name')}
        </label>
        <input
          id="webhook-description"
          value={description}
          onChange={e => setDescription(e.target.value)}
          placeholder={t('create.namePlaceholder')}
          maxLength={200}
          className="h-9 rounded-[6px] border border-rule-strong bg-white px-3 font-sans text-[13px] text-ink placeholder:text-ink-faint focus:border-ink focus:outline-none"
        />
      </div>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="pb-1.5 font-sans text-[13px] font-medium text-ink">{t('create.events')}</legend>
        <EventPicker value={events} onChange={setEvents} t={t} />
      </fieldset>

      <p className="flex items-start gap-2 font-sans text-[11.5px] leading-[1.5] text-ink-muted">
        <RotateCw className="w-3 h-3 mt-0.5 shrink-0 text-ink-warm" />
        {t('create.retryNote', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })}
      </p>
    </DeveloperDialog>
  )
}

/** The test `ping` arriving: polls the deliveries until its first attempt shows (about 20 seconds at most). */
function TestArrival({
  webhookId,
  eventId,
  loadDeliveries,
  t,
}: {
  webhookId: string
  eventId: string | null
  loadDeliveries: (webhookId: string) => Promise<DeliveryView[]>
  t: T
}) {
  const [attempt, setAttempt] = useState<DeliveryView | null>(null)
  const [gaveUp, setGaveUp] = useState(eventId === null)
  const tries = useRef(0)

  useEffect(() => {
    if (!eventId) return
    let live = true
    const tick = async () => {
      tries.current += 1
      try {
        const list = await loadDeliveries(webhookId)
        const hit = list.find(d => d.eventId === eventId)
        if (!live) return
        if (hit) return setAttempt(hit)
      } catch (error) {
        // error-reporting: log-only — the webhook exists; its own page shows the deliveries.
        void error
      }
      if (!live) return
      if (tries.current >= 10) return setGaveUp(true)
      timer = setTimeout(() => void tick(), 2000)
    }
    let timer = setTimeout(() => void tick(), 1500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [webhookId, eventId, loadDeliveries])

  return (
    <div className="overflow-hidden rounded-[6px] border border-rule">
      <div className="flex items-center justify-between gap-3 px-3 py-2 bg-band border-b border-rule">
        <span className={monoMeta}>{t('added.testEvent')}</span>
        {eventId && <span className="font-mono text-[10.5px] text-ink-warm truncate">{eventId}</span>}
      </div>
      <div className="flex items-center gap-2.5 px-3 py-2.5">
        <code className="font-mono text-[12px] text-ink">ping</code>
        {attempt ? (
          <>
            <StatusChip status={attempt.status} />
            {attempt.latencyMs !== null && <span className="font-mono text-[11px] text-ink-soft">{t('deliveries.ms', { ms: attempt.latencyMs.toLocaleString() })}</span>}
            <span className={cn('ml-auto font-sans text-[12.5px] font-medium', attempt.ok ? 'text-ok' : 'text-[#C2410C]')}>
              {attempt.ok ? t('added.delivered') : t('added.notDelivered')}
            </span>
          </>
        ) : gaveUp ? (
          <span className="ml-auto font-sans text-[12.5px] text-ink-muted">{eventId ? t('added.slow') : t('added.testFailed')}</span>
        ) : (
          <span className="ml-auto flex items-center gap-1.5 font-sans text-[12.5px] text-ink-muted">
            <Loader className="w-3 h-3 animate-spin" />
            {t('added.sending')}
          </span>
        )}
      </div>
    </div>
  )
}

/** A signing secret, once: after adding (with the test above it) or after "New secret". */
export function SecretDialog({
  open,
  title,
  icon,
  secret,
  url,
  note,
  onDone,
  children,
  t,
}: {
  open: boolean
  title: string
  icon?: React.ReactNode
  secret: string
  url: string
  note: string | null
  onDone: () => void
  children?: React.ReactNode
  t: T
}) {
  const [copy, setCopy] = useState<CopyState>('idle')
  return (
    <DeveloperDialog
      open={open}
      onOpenChange={() => {}}
      locked
      icon={icon}
      title={title}
      closeLabel={t('secret.dismiss')}
      footer={
        <>
          <span className="flex-1 min-w-[160px] font-sans text-[12px] leading-[1.45] text-ink-muted">{note}</span>
          <button type="button" onClick={onDone} className={flatButtonClass('neutral')}>
            {t('secret.dismiss')}
          </button>
        </>
      }
    >
      {children}
      <div className="flex flex-col gap-2.5 rounded-[8px] border-[1.5px] border-ink bg-[#FFFBF7] p-3">
        <span className="flex items-center gap-2">
          <KeyRound className="w-3.5 h-3.5 text-flame" />
          <span className="font-sans text-[13px] font-semibold text-ink">{t('secret.title')}</span>
          <span className="font-mono text-[10px] font-medium uppercase tracking-[0.12em] text-flame">{t('secret.eyebrow')}</span>
        </span>
        <div className="flex items-center gap-2">
          <code className="flex-1 min-w-0 rounded-[6px] border border-rule bg-white px-2.5 py-2 font-mono text-[11.5px] text-ink break-all select-all">{secret}</code>
          <button type="button" onClick={() => void copyText(secret, setCopy)} className={flatButtonClass('primary', 'sm', 'shrink-0')}>
            {copy === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copy === 'copied' ? t('secret.copied') : t('secret.copy')}
          </button>
        </div>
        {copy === 'failed' && (
          <p role="status" className="font-sans text-[12px] leading-[1.5] text-[#9A3412]">
            {t('secret.copyFailed')}
          </p>
        )}
        <p className="font-sans text-[12px] leading-[1.5] text-ink-soft">{t('secret.body', { host: hostOf(url) })}</p>
      </div>
    </DeveloperDialog>
  )
}

/** v9HYk ③: delete, offering Pause instead when it is on. */
export function DeleteWebhookDialog({
  row,
  onCancel,
  onDelete,
  onPause,
  t,
}: {
  row: WebhookView | null
  onCancel: () => void
  onDelete: (row: WebhookView) => Promise<void>
  onPause: (row: WebhookView) => Promise<void>
  t: T
}) {
  const [busy, setBusy] = useState<'delete' | 'pause' | null>(null)
  const run = async (kind: 'delete' | 'pause') => {
    if (!row) return
    setBusy(kind)
    try {
      await (kind === 'delete' ? onDelete(row) : onPause(row))
    } catch (error) {
      reportHandledError(error, `ui.webhooks.${kind}`)
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }
  return (
    <DeveloperDialog
      open={row !== null}
      onOpenChange={open => !open && onCancel()}
      title={t('deleteDialog.title', { name: row ? webhookName(row) : '' })}
      description={row ? t('deleteDialog.body', { url: row.url }) : ''}
      closeLabel={t('create.cancel')}
      footer={
        <>
          {row?.status === 'active' && (
            <button type="button" onClick={() => void run('pause')} disabled={busy !== null} className={flatButtonClass('neutral')}>
              {busy === 'pause' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Pause className="w-3.5 h-3.5" />}
              {t('deleteDialog.pauseInstead')}
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={onCancel} className={flatButtonClass('neutral')}>
              {t('create.cancel')}
            </button>
            <button type="button" onClick={() => void run('delete')} disabled={busy !== null} className={dangerButtonClass}>
              {busy === 'delete' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              {t('deleteDialog.confirm')}
            </button>
          </div>
        </>
      }
    />
  )
}

/** Pause / Turn on icon for the toggle. */
export function ToggleIcon({ active, busy }: { active: boolean; busy: boolean }) {
  if (busy) return <Loader className="w-3.5 h-3.5 animate-spin" />
  return active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />
}
