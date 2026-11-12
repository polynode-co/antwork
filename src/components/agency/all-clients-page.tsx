'use client'

import React from 'react'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight, Plus, Unplug } from 'lucide-react'
import { Link, useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { CreateWorkspaceModal } from '@/components/workspace/create-workspace-modal'
import { formatWhen } from '@/components/posts/shared/approval-panel'
import { useBillingHref } from '@/hooks/use-billing-href'
import { reportHandledError } from '@/lib/error-reporting'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'
import type { AgencyClient, AgencyOverview } from '@/lib/agency/types'
import { PlatformIcon } from '@/components/routines/routine-visuals'
import { AgencyQueue } from './agency-queue'

/**
 * `/workspace/[id]/agency`, the all-clients view (Agency), as the Pencil
 * frame "All clients v3" (p6Px4): a one-line summary, every client workspace
 * as a table row (its platforms and account count, the ones to reconnect,
 * posts to approve, the next post, its client link), then one queue of their
 * posts with the approval actions inline.
 *
 * The overview route decides who gets in. An owner without Agency is sent to
 * the plan; anyone else (an editor) gets the 404, since nothing here is theirs.
 */
export function AllClientsPage() {
  const t = useTranslations('agency')
  const { user } = useAuth()
  const router = useRouter()
  const upgradeHref = useBillingHref()
  const [overview, setOverview] = React.useState<AgencyOverview | null>(null)
  const [state, setState] = React.useState<'loading' | 'ready' | 'failed' | 'not_found'>('loading')
  const [creating, setCreating] = React.useState(false)

  const load = React.useCallback(async () => {
    if (!user) return
    try {
      const response = await fetch('/api/agency/overview', {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      })
      if (response.status === 403) {
        router.replace(upgradeHref({ plan: 'agency', reason: 'all_clients' }) as never)
        return
      }
      if (response.status === 404) {
        setState('not_found')
        return
      }
      if (!response.ok) throw new Error(`agency overview ${response.status}`)
      setOverview((await response.json()) as AgencyOverview)
      setState('ready')
    } catch (error) {
      reportHandledError(error, 'agency.overview')
      setState((s) => (s === 'ready' ? s : 'failed'))
    }
  }, [user, router])

  React.useEffect(() => {
    void load()
  }, [load])

  if (state === 'not_found') notFound()
  if (state === 'loading') return <BrandedLoading />

  const reconnect = overview ? overview.clients.reduce((n, c) => n + c.toReconnect, 0) : 0
  const summary = overview
    ? [
        t('summary.clients', { count: overview.totals.clients }),
        overview.totals.accounts > 0 ? t('summary.accounts', { count: overview.totals.accounts }) : null,
        overview.counts.pending_approval > 0 ? t('summary.waiting', { count: overview.counts.pending_approval }) : null,
        reconnect > 0 ? t('summary.reconnect', { count: reconnect }) : null,
      ]
        .filter(Boolean)
        .join(' · ')
    : null

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="w-full px-4 sm:px-6 md:px-7 pt-6 md:pt-8 pb-10 flex flex-col gap-5">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex flex-col gap-1">
              <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">{t('title')}</h1>
              {summary && <p className="font-sans text-[13px] text-ink-soft">{summary}</p>}
            </div>
            <button type="button" onClick={() => setCreating(true)} className={flatButtonClass('primary')}>
              <Plus className="w-3.5 h-3.5" aria-hidden />
              {t('newClient')}
            </button>
          </header>

          {state === 'failed' || !overview ? (
            <div className="flex flex-col items-start gap-3 py-10">
              <p className="font-sans text-[14px] text-ink-soft">{t('loadFailed')}</p>
              <button type="button" onClick={() => void load()} className={flatButtonClass()}>
                {t('retry')}
              </button>
            </div>
          ) : (
            <>
              <ClientsTable clients={overview.clients} />
              <AgencyQueue overview={overview} onChanged={load} />
            </>
          )}
        </div>
      </div>
      <CreateWorkspaceModal open={creating} onOpenChange={setCreating} />
    </PageShell>
  )
}

const HEAD = 'font-mono text-[10px] tracking-[0.12em] uppercase text-ink-muted'

/** The columns, shared by the header and the rows so they line up. */
const CLIENT_COLS =
  'md:grid md:grid-cols-[minmax(0,1.3fr)_minmax(0,1.6fr)_120px_140px_minmax(0,1fr)_16px] md:items-center md:gap-x-4'

/** Every client workspace, one row each; a row opens that workspace's Home. */
function ClientsTable({ clients }: { clients: AgencyClient[] }) {
  const t = useTranslations('agency.table')
  return (
    <div className="bg-white border border-rule rounded-[8px] overflow-hidden">
      <div className={cn(CLIENT_COLS, 'hidden px-4 h-[34px] border-b border-rule')}>
        <span className={HEAD}>{t('client')}</span>
        <span className={HEAD}>{t('accounts')}</span>
        <span className={HEAD}>{t('toApprove')}</span>
        <span className={HEAD}>{t('nextPost')}</span>
        <span className={HEAD}>{t('clientLink')}</span>
        <span />
      </div>
      <ul>
        {clients.map((client) => (
          <ClientRow key={client.id} client={client} />
        ))}
      </ul>
    </div>
  )
}

function ClientRow({ client }: { client: AgencyClient }) {
  const t = useTranslations('agency.table')
  const locale = useLocale()
  const next = client.nextAt ? new Date(client.nextAt) : null
  return (
    <li className="border-b border-rule last:border-b-0">
      <Link
        href={`/workspace/${client.id}/home` as never}
        aria-label={t('open', { name: client.name })}
        className={cn(CLIENT_COLS, 'flex flex-col gap-2 px-4 py-3 min-h-[56px] transition-colors hover:bg-band/60')}
      >
        <span className="flex items-center gap-3 min-w-0">
          <ClientMark name={client.name} logoUrl={client.logoUrl} />
          <span className="font-sans text-[13.5px] font-semibold text-ink truncate">{client.name}</span>
          <ChevronRight className="md:hidden ml-auto w-4 h-4 shrink-0 text-ink-muted" aria-hidden />
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0">
          {client.platforms.map((p) => (
            <PlatformIcon key={p} platform={p} size={15} />
          ))}
          <span className="font-mono text-[11.5px] text-ink-soft tabular-nums">{client.accounts}</span>
          {client.toReconnect > 0 && (
            <span className="ml-1 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-flame-tint text-flame font-mono text-[10.5px] whitespace-nowrap">
              <Unplug className="w-3 h-3" aria-hidden />
              {t('toReconnect', { count: client.toReconnect })}
            </span>
          )}
        </span>
        <span>
          <span
            className={cn(
              'inline-block px-1.5 py-0.5 border rounded-[3px] font-mono text-[10.5px] whitespace-nowrap',
              client.toApprove > 0 ? 'border-flame bg-flame-tint text-flame' : 'border-rule text-ink-muted'
            )}
          >
            {t('approveCount', { count: client.toApprove })}
          </span>
        </span>
        <span className={cn('font-mono text-[11.5px] whitespace-nowrap', next ? 'text-ink' : 'text-ink-muted')}>
          {next ? formatWhen(next, locale) : t('nothingNext')}
        </span>
        <span className="hidden md:block font-mono text-[11.5px] text-ink-soft truncate">{client.clientName ?? '—'}</span>
        <ChevronRight className="hidden md:block w-4 h-4 text-ink-muted" aria-hidden />
      </Link>
    </li>
  )
}

/** The workspace logo, or its initial on ink, as the sidebar's switcher draws it. */
function ClientMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const size = 'w-7 h-7 rounded-[4px] text-[13px]'
  const proxied = getImageUrl(logoUrl || undefined)
  if (proxied) {
    return <Image src={proxied} alt="" width={28} height={28} className={cn('object-contain shrink-0', size)} unoptimized />
  }
  return (
    <span className={cn('flex items-center justify-center shrink-0 bg-ink font-bold text-white', size)}>
      {name.charAt(0).toUpperCase()}
    </span>
  )
}
