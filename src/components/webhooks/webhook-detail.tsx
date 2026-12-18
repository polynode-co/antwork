'use client'

import { useCallback, useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowLeft, ArrowUpRight, BookOpen, Check, Copy, Loader, Lock, MoreHorizontal, RefreshCw, Send, Trash2, TriangleAlert } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { DeveloperHeader, devPad, monoMeta } from '@/components/developer/developer-header'
import { copyText, type CopyState } from '@/components/developer/developer-dialog'
import { formatDay } from '@/components/developer/developer-time'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Link, useRouter } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import { DELIVERY_RETENTION_DAYS, DISABLE_AFTER_CONSECUTIVE_FAILURES } from '@/lib/webhooks/types'
import {
  WEBHOOK_EVENT_GROUPS,
  deliveryOutcome,
  deliveryWhen,
  webhookHealth,
  webhookName,
  type DeliveryView,
  type WebhookView,
} from '@/lib/webhooks/display'
import { DeleteWebhookDialog, EventPicker, SecretDialog, StatusChip, ToggleIcon } from './webhook-parts'
import { useWebhooks } from './use-webhooks'

/**
 * One webhook's page (antwork.pen uqpwB, phone CzKUQ): what it sends, its
 * last 50 delivery attempts (`GET …/deliveries`, kept 30 days), its signing
 * secret, and Send test / Pause / Delete. Reached from a row of the Webhooks
 * list; the Webhooks tab stays the open one.
 */

type T = ReturnType<typeof useTranslations>
const PAGE = 10

export function WebhookDetail({ workspaceId, webhookId }: { workspaceId: string; webhookId: string }) {
  const { loading: authLoading, user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const t = useTranslations('webhooks')
  const router = useRouter()
  const hooks = useWebhooks(workspaceId)
  const { rows, loadError, loadDeliveries } = hooks
  const row = rows?.find(r => r.id === webhookId) ?? null

  const [deliveries, setDeliveries] = useState<DeliveryView[] | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [secret, setSecret] = useState<string | null>(null)
  const [editingEvents, setEditingEvents] = useState(false)

  const refresh = useCallback(async () => {
    setRefreshing(true)
    try {
      setDeliveries(await loadDeliveries(webhookId))
    } catch (error) {
      reportHandledError(error, 'ui.webhooks.deliveries')
      setDeliveries(d => d ?? [])
    } finally {
      setRefreshing(false)
    }
  }, [loadDeliveries, webhookId])

  const found = row !== null
  useEffect(() => {
    if (user && found) void refresh()
  }, [user, found, refresh])

  if (authLoading || rows === null) return <BrandedLoading />

  const workspaceName = currentWorkspace?.id === workspaceId ? currentWorkspace.name : null
  const listHref = `/workspace/${workspaceId}/webhooks`

  const run = async (kind: 'test' | 'toggle' | 'rotate', fn: () => Promise<void>) => {
    setBusy(kind)
    try {
      await fn()
    } catch (error) {
      reportHandledError(error, `ui.webhooks.${kind}`)
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }
  const sendTest = () =>
    run('test', async () => {
      await hooks.sendTest(webhookId)
      toast.success(t('testQueued'))
      // The ping is delivered by the queue, a moment later.
      setTimeout(() => void refresh(), 4000)
    })
  const toggle = (target: WebhookView) =>
    run('toggle', () => hooks.update(target.id, { status: target.status === 'active' ? 'disabled' : 'active' }))
  const rotate = () => run('rotate', async () => setSecret(await hooks.rotateSecret(webhookId)))
  const saveEvents = async (next: string[]) => {
    if (next.length === 0) return
    try {
      await hooks.update(webhookId, { events: next })
    } catch (error) {
      reportHandledError(error, 'ui.webhooks.events')
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    }
  }

  const docs = (
    <Link href="/docs/api/webhooks" className={flatButtonClass('neutral')}>
      <BookOpen className="w-3.5 h-3.5" />
      {t('docs')}
      <ArrowUpRight className="w-3 h-3 text-ink-warm" />
    </Link>
  )

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <DeveloperHeader tab="webhooks" workspaceId={workspaceId} workspaceName={workspaceName} ownCount={loadError ? null : rows.length} actions={docs} />

        <div className={cn(devPad, 'pt-4 pb-10 flex flex-col gap-4')}>
          <nav className="flex items-center gap-2 font-sans text-[13px]">
            <Link href={listHref as never} className="flex items-center gap-1.5 text-ink-soft hover:text-ink">
              <ArrowLeft className="w-3.5 h-3.5" />
              {t('detail.back')}
            </Link>
            {row && (
              <>
                <span className="hidden md:inline text-ink-faint">/</span>
                <span className="hidden md:inline font-medium text-ink truncate">{webhookName(row)}</span>
              </>
            )}
          </nav>

          {loadError || !row ? (
            <div className="flex flex-col items-start gap-2 rounded-[8px] border border-rule bg-white p-6">
              <h2 className="font-sans text-[15px] font-semibold text-ink">{loadError ? t('refusedTitle') : t('detail.notFound')}</h2>
              <p className="font-sans text-[13px] text-ink-soft">{loadError ?? t('detail.notFoundBody')}</p>
            </div>
          ) : (
            <>
              <DetailHead
                row={row}
                busy={busy}
                onTest={() => void sendTest()}
                onToggle={() => void toggle(row)}
                onDelete={() => setDeleting(true)}
                onChangeEvents={() => setEditingEvents(true)}
                t={t}
              />
              <FailingAlert row={row} t={t} />

              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
                <Deliveries deliveries={deliveries} refreshing={refreshing} onRefresh={() => void refresh()} t={t} />

                <aside className="flex flex-col gap-5 min-w-0">
                  <section className="hidden md:flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="font-sans text-[13.5px] font-semibold text-ink">{t('detail.events')}</h2>
                      <button type="button" onClick={() => setEditingEvents(e => !e)} className="font-sans text-[12.5px] text-[#C2410C] hover:underline underline-offset-2">
                        {editingEvents ? t('detail.done') : t('detail.changeEvents')}
                      </button>
                    </div>
                    {editingEvents ? (
                      <EventPicker value={row.events} onChange={next => void saveEvents(next)} t={t} />
                    ) : (
                      <SubscribedEvents events={row.events} t={t} />
                    )}
                  </section>

                  <section className="flex flex-col gap-2">
                    <div className="hidden md:flex items-center justify-between gap-3">
                      <h2 className="font-sans text-[13.5px] font-semibold text-ink">{t('secret.title')}</h2>
                      <button
                        type="button"
                        onClick={() => void rotate()}
                        disabled={busy === 'rotate'}
                        className="inline-flex items-center gap-1 font-sans text-[12.5px] text-[#C2410C] hover:underline underline-offset-2 disabled:opacity-50"
                      >
                        {busy === 'rotate' && <Loader className="w-3 h-3 animate-spin" />}
                        {t('secret.new')}
                      </button>
                    </div>
                    <div className="flex flex-col gap-2.5 rounded-[8px] border border-rule bg-white p-3.5">
                      <div className="flex items-center gap-2.5">
                        <span className="flex flex-1 min-w-0 items-center gap-2 rounded-[6px] border border-rule bg-band px-2.5 py-2 font-mono text-[11.5px] text-ink-soft">
                          <Lock className="w-3 h-3 shrink-0 text-ink-warm" />
                          <span className="md:hidden font-sans text-[13px] font-medium text-ink">{t('secret.title')}</span>
                          <span className="truncate">whsec_••••••••••••••••••••</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => void rotate()}
                          disabled={busy === 'rotate'}
                          className="md:hidden shrink-0 font-sans text-[12.5px] text-[#C2410C]"
                        >
                          {t('secret.new')}
                        </button>
                      </div>
                      <p className="hidden md:block font-sans text-[12px] leading-[1.5] text-ink-soft">{t('secret.hint')}</p>
                    </div>
                  </section>

                  <section className="hidden md:flex flex-col gap-2">
                    <h2 className="font-sans text-[13.5px] font-semibold text-ink">{t('detail.details')}</h2>
                    <DetailsList row={row} workspaceName={workspaceName} t={t} />
                  </section>
                </aside>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Phone: the Events panel is hidden, so More › Change events opens the checklist as a bottom sheet. */}
      {row && editingEvents && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-40 max-h-[70dvh] overflow-y-auto rounded-t-[12px] border-t border-rule bg-white p-4 shadow-[0_-8px_30px_-12px_rgba(26,26,26,0.3)]">
          <div className="flex items-center justify-between pb-3">
            <span className="font-sans text-[14px] font-semibold text-ink">{t('detail.changeEvents')}</span>
            <button type="button" onClick={() => setEditingEvents(false)} className={flatButtonClass('neutral', 'xs')}>
              {t('detail.done')}
            </button>
          </div>
          <EventPicker value={row.events} onChange={next => void saveEvents(next)} t={t} />
        </div>
      )}

      <DeleteWebhookDialog
        row={deleting ? row : null}
        onCancel={() => setDeleting(false)}
        onDelete={async target => {
          await hooks.remove(target.id)
          setDeleting(false)
          router.push(listHref as never)
        }}
        onPause={async target => {
          await hooks.update(target.id, { status: 'disabled' })
          setDeleting(false)
        }}
        t={t}
      />
      {row && secret && (
        <SecretDialog open title={t('secret.newTitle')} secret={secret} url={row.url} note={null} onDone={() => setSecret(null)} t={t} />
      )}
    </PageShell>
  )
}

function DetailHead({
  row,
  busy,
  onTest,
  onToggle,
  onDelete,
  onChangeEvents,
  t,
}: {
  row: WebhookView
  busy: string | null
  onTest: () => void
  onToggle: () => void
  onDelete: () => void
  onChangeEvents: () => void
  t: T
}) {
  const [copy, setCopy] = useState<CopyState>('idle')
  const onCopyState = (s: CopyState) => {
    setCopy(s)
    if (s === 'failed') toast.error(t('detail.copyFailed'))
  }
  const health = webhookHealth(row)
  const on = row.status === 'active'
  const pill =
    health === 'paused'
      ? { label: t('status.paused'), cls: 'bg-band text-ink-soft', dot: 'bg-ink-faint' }
      : health === 'failing'
        ? { label: t('status.failing'), cls: 'bg-[#FDF0EC] text-[#C2410C]', dot: 'bg-[#E5484D]' }
        : { label: t('status.on'), cls: 'bg-[#E8F3EC] text-[#15803D]', dot: 'bg-ok' }

  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="flex flex-col gap-1.5 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="font-ibm-plex font-light text-[22px] leading-tight text-ink truncate">{webhookName(row)}</h2>
          <span className={cn('inline-flex items-center gap-1.5 rounded-[4px] px-2 py-0.5 font-sans text-[12px]', pill.cls)}>
            <span className={cn('w-1.5 h-1.5 rounded-full', pill.dot)} aria-hidden />
            {pill.label}
          </span>
        </div>
        <span className="flex items-center gap-2 min-w-0 font-mono text-[11.5px] text-ink-soft">
          <span className="hidden md:inline">POST</span>
          <span className="truncate select-all" title={row.url}>{row.url}</span>
          <button
            type="button"
            onClick={() => void copyText(row.url, onCopyState)}
            aria-label={t('detail.copyUrl')}
            title={t('detail.copyUrl')}
            className="hidden md:inline-flex shrink-0 text-ink-warm hover:text-ink"
          >
            {copy === 'copied' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 md:flex md:items-center">
        <button type="button" onClick={onTest} disabled={busy === 'test'} className={flatButtonClass('neutral')}>
          {busy === 'test' ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
          {t('row.test')}
        </button>
        <button type="button" onClick={onToggle} disabled={busy === 'toggle'} className={flatButtonClass('neutral')}>
          <ToggleIcon active={on} busy={busy === 'toggle'} />
          {on ? t('detail.pause') : t('row.turnOn')}
        </button>
        <button type="button" onClick={onDelete} className={flatButtonClass('neutral', 'sm', 'hidden md:inline-flex')}>
          <Trash2 className="w-3.5 h-3.5" />
          {t('detail.delete')}
        </button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className={flatButtonClass('neutral', 'sm', 'md:hidden')}>
              <MoreHorizontal className="w-3.5 h-3.5" />
              {t('detail.more')}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onChangeEvents}>{t('detail.changeEvents')}</DropdownMenuItem>
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Trash2 />
              {t('detail.delete')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}

/** The red line under the head while events are failing in a row, or after it paused itself. */
export function FailingAlert({ row, t }: { row: WebhookView; t: T }) {
  const health = webhookHealth(row)
  const pausedByFailures = row.status !== 'active' && row.disabledReason === 'consecutive_failures'
  if (health !== 'failing' && !pausedByFailures) return null
  const n = row.consecutiveFailures
  const headline = pausedByFailures
    ? t('alert.paused', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })
    : row.lastStatus !== null
      ? n > 1
        ? t('alert.answeredTimes', { status: row.lastStatus, count: n })
        : t('alert.answered', { status: row.lastStatus })
      : t('alert.noAnswer', { count: Math.max(n, 1) })
  return (
    <div className="flex items-start gap-2.5 rounded-[8px] border border-[#F3C9BC] bg-[#FDF0EC] px-3.5 py-2.5 font-sans text-[12.5px] text-[#9A3412]">
      <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
      <p className="flex-1 min-w-0">
        <span className="font-semibold">{headline}</span>{' '}
        {!pausedByFailures && (
          <>
            <span className="hidden md:inline">{t('alert.body', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })}</span>
            <span className="md:hidden">{t('alert.bodyShort', { failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })}</span>
          </>
        )}
      </p>
      {!pausedByFailures && (
        <span className="hidden md:inline shrink-0 font-mono text-[11px]">
          {n} / {DISABLE_AFTER_CONSECUTIVE_FAILURES}
        </span>
      )}
    </div>
  )
}

/** The last 50 attempts: a table on desktop, one card each on a phone. Ten at a time. */
export function Deliveries({
  deliveries,
  refreshing,
  onRefresh,
  t,
}: {
  deliveries: DeliveryView[] | null
  refreshing: boolean
  onRefresh: () => void
  t: T
}) {
  const locale = useLocale()
  const [shown, setShown] = useState(PAGE)
  const now = new Date()
  const cols = 'md:grid md:grid-cols-[96px_minmax(0,1.1fr)_minmax(0,1fr)_32px_48px_76px_minmax(0,1.3fr)] md:items-center md:gap-3'
  const visible = deliveries?.slice(0, shown) ?? []

  const when = (iso: string | null) => {
    if (!iso) return ''
    const w = deliveryWhen(iso, now, locale)
    return w.day === 'today' ? t('deliveries.today', { time: w.time }) : w.day === 'yesterday' ? t('deliveries.yesterday', { time: w.time }) : `${w.date} ${w.time}`
  }
  const result = (d: DeliveryView) => {
    const outcome = deliveryOutcome(d)
    const prefix = d.type === 'ping' && !d.ok ? `${t('deliveries.testPrefix')} · ` : ''
    if (outcome === 'ok') return d.attempt > 1 ? t('deliveries.deliveredOnTry', { n: d.attempt }) : t('deliveries.delivered')
    const answer = d.status !== null ? t('deliveries.answered', { status: d.status }) : t('deliveries.noAnswer')
    return `${prefix}${answer} · ${outcome === 'retry' ? t('deliveries.retrying') : t('deliveries.gaveUp')}`
  }

  return (
    <section className="flex flex-col gap-2 min-w-0">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="font-sans text-[13.5px] font-semibold text-ink">{t('deliveries.title')}</span>
          <span className={cn(monoMeta, 'hidden md:inline')}>{t('deliveries.meta', { days: DELIVERY_RETENTION_DAYS })}</span>
        </h2>
        <button type="button" onClick={onRefresh} disabled={refreshing} className="hidden md:inline-flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft hover:text-ink">
          <RefreshCw className={cn('w-3.5 h-3.5', refreshing && 'animate-spin')} />
          {t('deliveries.refresh')}
        </button>
        <span className={cn(monoMeta, 'md:hidden')}>{t('deliveries.metaShort')}</span>
      </div>

      <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
        <div className={cn('hidden px-4 py-2.5 bg-band border-b border-rule', cols)}>
          {[t('deliveries.time'), t('deliveries.event'), t('deliveries.eventId'), t('deliveries.try'), t('deliveries.status'), t('deliveries.latency'), t('deliveries.result')].map((h, i) => (
            <span key={h} className={cn(monoMeta, (i === 3 || i === 5) && 'text-right')}>
              {h}
            </span>
          ))}
        </div>

        {deliveries === null ? (
          <div className="flex justify-center p-6">
            <Loader className="w-4 h-4 animate-spin text-ink-muted" />
          </div>
        ) : deliveries.length === 0 ? (
          <p className="px-4 py-6 font-sans text-[13px] text-ink-muted">{t('deliveries.none')}</p>
        ) : (
          <ul>
            {visible.map(d => {
              const outcome = deliveryOutcome(d)
              const tone = outcome === 'ok' ? 'text-ink-soft' : 'text-[#C2410C]'
              return (
                <li key={d.id} className={cn('flex items-start gap-3 px-4 py-2.5 border-b border-rule', cols, outcome !== 'ok' && 'md:bg-[#FFFBF7]')}>
                  <span className="hidden md:block font-mono text-[11.5px] text-ink">{when(d.createdAt)}</span>
                  <span className="md:hidden pt-0.5">
                    <StatusChip status={d.status} />
                  </span>
                  <span className="flex flex-col gap-0.5 min-w-0">
                    <span className="flex items-center gap-1.5 min-w-0">
                      <code className="font-mono text-[11.5px] text-ink truncate">{d.type}</code>
                      {d.type === 'ping' && (
                        <span className="rounded-[3px] bg-band px-1 py-px font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-warm">{t('deliveries.test')}</span>
                      )}
                    </span>
                    <span className="md:hidden font-mono text-[10.5px] text-ink-warm">
                      {when(d.createdAt)} · {t('deliveries.tryN', { n: d.attempt })}
                    </span>
                  </span>
                  <code className="hidden md:block font-mono text-[11px] text-ink-soft truncate" title={d.eventId}>
                    {d.eventId}
                  </code>
                  <span className="hidden md:block text-right font-mono text-[11.5px] text-ink">{d.attempt}</span>
                  <span className="hidden md:block">
                    <StatusChip status={d.status} />
                  </span>
                  <span className="hidden md:block text-right font-mono text-[11.5px] text-ink">
                    {d.latencyMs !== null ? t('deliveries.ms', { ms: d.latencyMs.toLocaleString(locale) }) : '—'}
                  </span>
                  <span className={cn('hidden md:block font-sans text-[12.5px] truncate', tone)} title={d.error ?? undefined}>
                    {result(d)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}

        {deliveries && deliveries.length > 0 && (
          <div className="hidden md:flex items-center justify-between gap-3 px-4 py-3">
            <span className="font-sans text-[12.5px] text-ink-soft">
              {t('deliveries.showing', { shown: visible.length, total: deliveries.length })}
            </span>
            {shown < deliveries.length && (
              <button type="button" onClick={() => setShown(s => s + PAGE)} className="font-sans text-[12.5px] font-medium text-ink hover:underline underline-offset-2">
                {t('deliveries.loadMore')}
              </button>
            )}
          </div>
        )}
        {deliveries && shown < deliveries.length && (
          <button type="button" onClick={() => setShown(s => s + PAGE)} className="md:hidden w-full px-4 py-2.5 font-sans text-[12.5px] font-medium text-ink">
            {t('deliveries.loadMore')}
          </button>
        )}
      </div>
    </section>
  )
}

function SubscribedEvents({ events, t }: { events: string[]; t: T }) {
  return (
    <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
      {WEBHOOK_EVENT_GROUPS.map(([group, types]) => {
        const on = types.filter(type => events.includes(type))
        if (on.length === 0) return null
        return (
          <div key={group} className="flex flex-col gap-1 px-3.5 py-2.5 border-b border-rule last:border-b-0">
            <span className={monoMeta}>{t(`groups.${group}`)}</span>
            {on.map(type => (
              <span key={type} className="flex items-center gap-2 font-mono text-[11.5px] text-ink">
                <Check className="w-3 h-3 text-ink-warm" />
                {type}
              </span>
            ))}
          </div>
        )
      })}
    </div>
  )
}

function DetailsList({ row, workspaceName, t }: { row: WebhookView; workspaceName: string | null; t: T }) {
  const locale = useLocale()
  const last = row.lastDeliveryAt ? deliveryWhen(row.lastDeliveryAt, new Date(), locale) : null
  const lastLabel = last
    ? `${last.day === 'today' ? t('deliveries.today', { time: last.time }) : last.day === 'yesterday' ? t('deliveries.yesterday', { time: last.time }) : `${last.date} ${last.time}`}${row.lastStatus !== null ? ` · ${row.lastStatus}` : ''}`
    : t('row.never')
  const items: Array<[string, string]> = [
    [t('detail.name'), webhookName(row)],
    ...(workspaceName ? ([[t('detail.workspace'), workspaceName]] as Array<[string, string]>) : []),
    ...(row.createdAt ? ([[t('detail.added'), formatDay(row.createdAt, locale)]] as Array<[string, string]>) : []),
    [t('detail.lastDelivery'), lastLabel],
  ]
  return (
    <dl className="overflow-hidden rounded-[8px] border border-rule bg-white">
      {items.map(([label, value]) => (
        <div key={label} className="flex items-center justify-between gap-3 px-3.5 py-2 border-b border-rule last:border-b-0">
          <dt className={monoMeta}>{label}</dt>
          <dd className="font-sans text-[12.5px] text-ink truncate">{value}</dd>
        </div>
      ))}
    </dl>
  )
}
