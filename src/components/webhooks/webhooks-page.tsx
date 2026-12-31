'use client'

import { useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { ArrowUpRight, BookOpen, Loader, MoreHorizontal, Plus, RotateCw, Send, Trash2, Webhook } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { DeveloperHeader, devPad, monoMeta } from '@/components/developer/developer-header'
import { useAgo } from '@/components/developer/developer-time'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Link, useRouter } from '@/i18n/routing'
import { reportHandledError } from '@/lib/error-reporting'
import { cn } from '@/lib/utils'
import { MAX_DELIVERY_ATTEMPTS, DISABLE_AFTER_CONSECUTIVE_FAILURES, MAX_ENDPOINTS_PER_WORKSPACE, WEBHOOK_EVENT_TYPES } from '@/lib/webhooks/types'
import { eventGroupOf, eventMessageKey, webhookName, type WebhookView } from '@/lib/webhooks/display'
import { AddWebhookDialog, DESTINATIONS, DeleteWebhookDialog, DestinationMark, StatusChip, ToggleIcon, WebhookStatus } from './webhook-parts'
import { useWebhooks } from './use-webhooks'

/**
 * Developer › Webhooks (antwork.pen X8YT6, empty Uge3q, dialogs v9HYk).
 *
 * One row per webhook (endpoint, events, status, last delivery, Send test or
 * Turn on); a row opens the webhook's own page with its deliveries
 * (`/webhooks/[webhookId]`, `webhook-detail.tsx`). Below the list, the events
 * there are and how to verify a request.
 *
 * A webhook belongs to ONE workspace (the one in the URL). The engine is
 * `src/lib/webhooks/endpoints.ts`, shared with `/api/v1/webhooks`. The signing
 * secret is shown once, because it is sealed server-side and never returned
 * again except by making a new one.
 */

type T = ReturnType<typeof useTranslations>

export function WebhooksPage({ workspaceId }: { workspaceId: string }) {
  const { loading: authLoading } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const t = useTranslations('webhooks')
  const hooks = useWebhooks(workspaceId)
  const { rows, loadError } = hooks
  const params = useSearchParams()

  // "Add a webhook" from the API keys page lands here with ?add=1.
  const [adding, setAdding] = useState(() => params.get('add') === '1')
  const [deleting, setDeleting] = useState<WebhookView | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  if (authLoading || rows === null) return <BrandedLoading />

  const workspaceName = currentWorkspace?.id === workspaceId ? currentWorkspace.name : null
  const full = rows.length >= MAX_ENDPOINTS_PER_WORKSPACE
  const empty = rows.length === 0

  const act = async (row: WebhookView, kind: 'test' | 'toggle') => {
    setBusy(`${row.id}:${kind}`)
    try {
      if (kind === 'test') {
        await hooks.sendTest(row.id)
        toast.success(t('testQueued'))
      } else {
        await hooks.update(row.id, { status: row.status === 'active' ? 'disabled' : 'active' })
      }
    } catch (error) {
      reportHandledError(error, `ui.webhooks.${kind}`)
      toast.error(error instanceof Error ? error.message : t('actionFailed'))
    } finally {
      setBusy(null)
    }
  }

  const docs = (
    <Link href="/docs/api/webhooks" className={flatButtonClass('neutral')}>
      <BookOpen className="w-3.5 h-3.5" />
      {t('docs')}
      <ArrowUpRight className="w-3 h-3 text-ink-warm" />
    </Link>
  )
  const addButton = (
    <button
      type="button"
      onClick={() => setAdding(true)}
      disabled={full}
      title={full ? t('full', { max: MAX_ENDPOINTS_PER_WORKSPACE }) : undefined}
      className={flatButtonClass('primary')}
    >
      <Plus className="w-3.5 h-3.5" />
      {t('add')}
    </button>
  )

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <DeveloperHeader
          tab="webhooks"
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          ownCount={loadError ? null : rows.length}
          actions={
            <>
              {docs}
              {!empty && !loadError && addButton}
            </>
          }
        />

        <div className={cn(devPad, 'pt-5 pb-10 flex flex-col gap-7')}>
          {loadError ? (
            <div className="flex flex-col items-start gap-2 rounded-[8px] border border-rule bg-white p-6">
              <Webhook className="w-5 h-5 text-ink-warm" />
              <h2 className="font-sans text-[15px] font-semibold text-ink">{t('refusedTitle')}</h2>
              <p className="font-sans text-[13px] text-ink-soft">{loadError}</p>
            </div>
          ) : (
            <section className="flex flex-col gap-2.5">
              <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
                <h2 className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="font-sans text-[13.5px] font-semibold text-ink">{t('section')}</span>
                  <span className={monoMeta}>
                    {t('countOf', { count: rows.length, max: MAX_ENDPOINTS_PER_WORKSPACE })}
                    {workspaceName ? ` · ${workspaceName}` : ''}
                  </span>
                </h2>
                {!empty && <p className="hidden md:block font-sans text-[12px] text-ink-muted">{t('intro')}</p>}
                {!empty && <div className="md:hidden">{addButton}</div>}
              </div>
              {empty ? (
                <WebhooksEmpty onAdd={() => setAdding(true)} t={t} />
              ) : (
                <WebhooksTable
                  rows={rows}
                  workspaceId={workspaceId}
                  busy={busy}
                  onTest={row => void act(row, 'test')}
                  onToggle={row => void act(row, 'toggle')}
                  onDelete={setDeleting}
                  t={t}
                />
              )}
            </section>
          )}

          {!empty && !loadError && (
            <div className="hidden md:grid gap-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <EventsReference t={t} />
              <VerifyRequest t={t} />
            </div>
          )}
        </div>
      </div>

      {/* Mounted only while open, so each opening starts from a blank form. */}
      {adding && (
        <AddWebhookDialog
          open
          onOpenChange={setAdding}
          used={rows.length}
          onCreate={hooks.create}
          loadDeliveries={hooks.loadDeliveries}
          t={t}
        />
      )}
      <DeleteWebhookDialog
        row={deleting}
        onCancel={() => setDeleting(null)}
        onDelete={async row => {
          await hooks.remove(row.id)
          setDeleting(null)
        }}
        onPause={async row => {
          await hooks.update(row.id, { status: 'disabled' })
          setDeleting(null)
        }}
        t={t}
      />
    </PageShell>
  )
}

export function WebhooksTable({
  rows,
  workspaceId,
  busy,
  onTest,
  onToggle,
  onDelete,
  t,
}: {
  rows: WebhookView[]
  workspaceId: string
  busy: string | null
  onTest: (row: WebhookView) => void
  onToggle: (row: WebhookView) => void
  onDelete: (row: WebhookView) => void
  t: T
}) {
  const router = useRouter()
  const ago = useAgo()
  const cols = 'md:grid md:grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_120px] md:items-center md:gap-4'
  const free = MAX_ENDPOINTS_PER_WORKSPACE - rows.length

  return (
    <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
      <div className={cn('hidden px-4 py-2.5 bg-band border-b border-rule', cols)}>
        {[t('table.endpoint'), t('table.events'), t('table.status'), t('table.lastDelivery')].map(h => (
          <span key={h} className={monoMeta}>
            {h}
          </span>
        ))}
      </div>
      <ul>
        {rows.map(row => {
          const href = `/workspace/${workspaceId}/webhooks/${row.id}`
          const all = WEBHOOK_EVENT_TYPES.every(type => row.events.includes(type))
          const on = row.status === 'active'
          const is = (k: string) => busy === `${row.id}:${k}`
          return (
            <li
              key={row.id}
              onClick={e => {
                if ((e.target as HTMLElement).closest('a,button,[role="menu"]')) return
                router.push(href as never)
              }}
              className={cn('flex flex-col gap-2 px-4 py-3 border-b border-rule cursor-pointer hover:bg-band/60', cols)}
            >
              <Link href={href as never} className="flex flex-col gap-0.5 min-w-0">
                <span className="flex items-center gap-2 min-w-0">
                  <span className={cn('font-sans text-[13.5px] font-medium truncate', on ? 'text-ink' : 'text-ink-muted')}>{webhookName(row)}</span>
                </span>
                <code className="font-mono text-[11px] text-ink-soft truncate">{row.url}</code>
              </Link>
              <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                {all ? (
                  <>
                    <EventChip label={t('row.allEvents')} />
                    <span className="font-mono text-[10.5px] text-ink-warm">{row.events.length}</span>
                  </>
                ) : (
                  row.events.map(type => <EventChip key={type} label={type} />)
                )}
              </span>
              <WebhookStatus row={row} t={t} />
              <span className="flex items-center gap-2 font-mono text-[11.5px] text-ink-soft">
                {row.lastDeliveryAt ? (
                  <>
                    <StatusChip status={row.lastStatus} />
                    {ago(row.lastDeliveryAt)}
                  </>
                ) : (
                  <span className="text-ink-faint">{t('row.never')}</span>
                )}
              </span>
              <span className="flex items-center gap-1.5 md:justify-end">
                {on ? (
                  <button type="button" onClick={() => onTest(row)} disabled={is('test')} className={flatButtonClass('neutral', 'xs')}>
                    {is('test') && <Loader className="w-3 h-3 animate-spin" />}
                    {t('row.test')}
                  </button>
                ) : (
                  <button type="button" onClick={() => onToggle(row)} disabled={is('toggle')} className={flatButtonClass('neutral', 'xs')}>
                    {is('toggle') && <Loader className="w-3 h-3 animate-spin" />}
                    {t('row.turnOn')}
                  </button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      aria-label={t('row.more', { name: webhookName(row) })}
                      className="flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-soft hover:bg-band hover:text-ink"
                    >
                      <MoreHorizontal className="w-4 h-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => router.push(href as never)}>
                      <RotateCw />
                      {t('row.deliveries')}
                    </DropdownMenuItem>
                    {on && (
                      <DropdownMenuItem onSelect={() => onToggle(row)}>
                        <ToggleIcon active busy={false} />
                        {t('detail.pause')}
                      </DropdownMenuItem>
                    )}
                    {on && (
                      <DropdownMenuItem onSelect={() => onTest(row)} className="md:hidden">
                        <Send />
                        {t('row.test')}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem variant="destructive" onSelect={() => onDelete(row)}>
                      <Trash2 />
                      {t('detail.delete')}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </span>
            </li>
          )
        })}
      </ul>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
        <span className="flex items-center gap-2 font-sans text-[12.5px] text-ink-soft">
          <RotateCw className="w-3.5 h-3.5 shrink-0 text-ink-warm" />
          {t('retryNote', { tries: MAX_DELIVERY_ATTEMPTS, failures: DISABLE_AFTER_CONSECUTIVE_FAILURES })}
        </span>
        <span className="font-mono text-[10.5px] text-ink-warm">
          {free === 1 ? t('oneSlotLeft') : t('slotsLeft', { count: free })}
        </span>
      </div>
    </div>
  )
}

function EventChip({ label }: { label: string }) {
  return <span className="rounded-[3px] border border-rule px-1.5 py-px font-mono text-[10.5px] text-ink-soft truncate max-w-full">{label}</span>
}

/** Uge3q: three steps, the one action, and where each tool keeps its URL. */
export function WebhooksEmpty({ onAdd, t }: { onAdd: () => void; t: T }) {
  return (
    <div className="overflow-hidden rounded-[8px] border border-rule bg-white">
      <div className="hidden md:grid grid-cols-[minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_120px] gap-4 px-4 py-2.5 bg-band border-b border-rule">
        {[t('table.endpoint'), t('table.events'), t('table.status'), t('table.lastDelivery')].map(h => (
          <span key={h} className={cn(monoMeta, 'text-ink-faint')}>
            {h}
          </span>
        ))}
      </div>
      <div className="grid gap-8 p-5 md:p-8 lg:grid-cols-2 lg:gap-12">
        <div className="flex flex-col gap-3 min-w-0">
          <span className="flex w-8 h-8 items-center justify-center rounded-[6px] border border-rule bg-white">
            <Webhook className="w-4 h-4 text-ink" />
          </span>
          <h3 className="font-ibm-plex font-light text-[22px] text-ink">{t('empty.title')}</h3>
          <p className="font-sans text-[13px] leading-[1.6] text-ink-soft">{t('empty.body', { max: MAX_ENDPOINTS_PER_WORKSPACE })}</p>
          <ol className="overflow-hidden rounded-[6px] border border-rule">
            {(['paste', 'pick', 'test'] as const).map((step, i) => (
              <li key={step} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2 border-b border-rule last:border-b-0">
                <span className="font-mono text-[11px] text-ink-warm">{i + 1}</span>
                <span className="font-sans text-[13px] font-medium text-ink">{t(`steps.${step}.title`)}</span>
                <span className="font-sans text-[12px] text-ink-muted">{t(`steps.${step}.body`)}</span>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" onClick={onAdd} className={flatButtonClass('primary', 'sm', 'h-9 px-4')}>
              <Plus className="w-3.5 h-3.5" />
              {t('empty.cta')}
            </button>
            <Link href="/docs/api/webhooks" className={flatButtonClass('neutral', 'sm', 'h-9')}>
              <BookOpen className="w-3.5 h-3.5" />
              {t('docs')}
              <ArrowUpRight className="w-3 h-3 text-ink-warm" />
            </Link>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 min-w-0">
          <span className={monoMeta}>{t('empty.where')}</span>
          <ul className="overflow-hidden rounded-[8px] border border-rule">
            {DESTINATIONS.map(d => (
              <li key={d} className="grid grid-cols-[130px_minmax(0,1fr)] items-center gap-3 px-3.5 py-2.5 border-b border-rule last:border-b-0">
                <span className="flex items-center gap-2.5 font-sans text-[13px] font-medium text-ink">
                  <DestinationMark d={d} />
                  {t(`where.${d}.label`)}
                </span>
                <span className="font-sans text-[12px] leading-[1.45] text-ink-soft">{t(`where.${d}.short`)}</span>
              </li>
            ))}
          </ul>
          <span className="flex items-center gap-2 font-sans text-[12px] text-ink-muted">
            {/* eslint-disable-next-line @next/next/no-img-element -- small static marks. */}
            <img src="/mcp-clients/claude-logo.svg" alt="" width={14} height={14} className="w-3.5 h-3.5" />
            {/* eslint-disable-next-line @next/next/no-img-element -- small static marks. */}
            <img src="/mcp-clients/chatgpt-logo.png" alt="" width={14} height={14} className="w-3.5 h-3.5" />
            {t('empty.aiNote')}
          </span>
        </div>
      </div>
    </div>
  )
}

/** Every event type, its sentence and its group. */
function EventsReference({ t }: { t: T }) {
  return (
    <section className="flex flex-col gap-2.5 min-w-0">
      <h2 className="flex items-baseline gap-2.5">
        <span className="font-sans text-[13.5px] font-semibold text-ink">{t('eventsRef.title')}</span>
        <span className={monoMeta}>{t('eventsRef.meta', { count: WEBHOOK_EVENT_TYPES.length })}</span>
      </h2>
      <ul className="overflow-hidden rounded-[8px] border border-rule bg-white">
        {WEBHOOK_EVENT_TYPES.map(type => (
          <li key={type} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-3 px-3.5 py-2 border-b border-rule last:border-b-0">
            <code className="font-mono text-[11.5px] text-ink truncate">{type}</code>
            <span className="font-sans text-[12.5px] text-ink-soft">{t(eventMessageKey(type))}</span>
            <span className={monoMeta}>{t(`groups.${eventGroupOf(type) ?? 'posts'}`)}</span>
          </li>
        ))}
      </ul>
      <p className="font-sans text-[12px] text-ink-muted">{t('noYouTube')}</p>
    </section>
  )
}

/** What a request carries and how to check it (Standard Webhooks). */
function VerifyRequest({ t }: { t: T }) {
  return (
    <section className="flex flex-col gap-2.5 min-w-0">
      <h2 className="flex items-baseline gap-2.5">
        <span className="font-sans text-[13.5px] font-semibold text-ink">{t('verify.title')}</span>
        <span className={monoMeta}>{t('verify.meta')}</span>
      </h2>
      <pre className="flex-1 rounded-[8px] bg-ink px-4 py-3.5 font-mono text-[11.5px] leading-[1.75] text-white overflow-x-auto whitespace-pre">
        {'POST /your/endpoint\nwebhook-id: evt_01JD8X4K2N7Q\nwebhook-timestamp: 1762953720\nwebhook-signature: v1,K5o2…\n\n'}
        <span className="text-white/45">{`# ${t('verify.line1')}\n# ${t('verify.line2')}\n# ${t('verify.line3')}`}</span>
      </pre>
    </section>
  )
}
