'use client'

import React from 'react'
import Image from 'next/image'
import { notFound } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Plus } from 'lucide-react'
import { Link, useRouter } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Eyebrow, PageShell } from '@/components/ui/app-page'
import { raisedButtonClass, raisedClass } from '@/components/ui/raised-button'
import { CreateWorkspaceModal } from '@/components/workspace/create-workspace-modal'
import { formatWhen } from '@/components/posts/shared/approval-panel'
import { useBillingHref } from '@/hooks/use-billing-href'
import { reportHandledError } from '@/lib/error-reporting'
import { getImageUrl } from '@/lib/image-utils'
import { cn } from '@/lib/utils'
import type { AgencyClient, AgencyOverview } from '@/lib/agency/types'
import { homeCard } from '@/components/home/card'
import { AgencyQueue } from './agency-queue'

/**
 * `/workspace/[id]/agency`, the all-clients view (Agency), as the Pencil
 * frame "All clients": every client workspace as a tile (accounts, the ones
 * to reconnect, posts to approve, the next post), then one queue of their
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

  return (
    <PageShell bleed>
      <div className="flex-1 min-h-0 overflow-auto">
        <div className="w-full px-4 sm:px-6 md:px-10 py-6 md:py-8 flex flex-col gap-6">
          <header className="flex items-end justify-between gap-4 flex-wrap">
            <div className="flex flex-col gap-2 min-w-0">
              {overview && (
                <Eyebrow>
                  [{t('kicker', { clients: overview.totals.clients, accounts: overview.totals.accounts })}]
                </Eyebrow>
              )}
              <h1 className="font-sans font-semibold text-[26px] md:text-[30px] leading-[1.1] tracking-[-0.02em] text-ink">
                {t('title')}
              </h1>
              <p className="font-sans text-[14px] leading-[1.55] text-ink-soft max-w-[720px]">{t('description')}</p>
            </div>
            <button
              type="button"
              onClick={() => setCreating(true)}
              className={raisedClass('primary', 'gap-2 px-4 py-2.5 text-[13px] font-semibold')}
            >
              <Plus className="w-[14px] h-[14px]" aria-hidden />
              {t('newClient')}
            </button>
          </header>

          {state === 'failed' || !overview ? (
            <div className="flex flex-col items-start gap-3 py-10">
              <p className="font-sans text-[14px] text-ink-soft">{t('loadFailed')}</p>
              <button type="button" onClick={() => void load()} className={raisedButtonClass('neutral', 'sm')}>
                {t('retry')}
              </button>
            </div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {overview.clients.map((client) => (
                  <ClientTile key={client.id} client={client} />
                ))}
              </div>
              <AgencyQueue overview={overview} onChanged={load} />
            </>
          )}
        </div>
      </div>
      <CreateWorkspaceModal open={creating} onOpenChange={setCreating} />
    </PageShell>
  )
}

/** One client: opens that workspace's Home. */
function ClientTile({ client }: { client: AgencyClient }) {
  const t = useTranslations('agency.tile')
  const locale = useLocale()
  const next = client.nextAt ? new Date(client.nextAt) : null
  return (
    <Link
      href={`/workspace/${client.id}/home` as never}
      aria-label={t('open', { name: client.name })}
      className={cn(homeCard, 'flex flex-col gap-3 p-4 min-w-0 transition-transform hover:-translate-y-[1px]')}
    >
      <span className="flex items-center gap-3 min-w-0">
        <ClientMark name={client.name} logoUrl={client.logoUrl} />
        <span className="flex flex-col min-w-0">
          <span className="font-sans text-[14px] font-semibold text-ink truncate">{client.name}</span>
          <span className="font-sans text-[12.5px] text-ink-muted truncate">
            {t('accounts', { count: client.accounts })}
            {client.toReconnect > 0 && (
              <span className="text-flame"> · {t('toReconnect', { count: client.toReconnect })}</span>
            )}
          </span>
        </span>
      </span>
      <span className="flex items-center justify-between gap-2 pt-3 border-t border-rule">
        <span
          className={cn(
            'px-1.5 py-0.5 border rounded-[3px] font-mono text-[11px] whitespace-nowrap',
            client.toApprove > 0 ? 'border-flame bg-flame-tint text-flame' : 'border-rule text-[#8C857D]'
          )}
        >
          {t('toApprove', { count: client.toApprove })}
        </span>
        <span className="font-mono text-[11px] text-ink-soft truncate">
          {next ? t('next', { when: formatWhen(next, locale) }) : t('nothingNext')}
        </span>
      </span>
    </Link>
  )
}

/** The workspace logo, or its initial on ink, as the sidebar's switcher draws it. */
function ClientMark({ name, logoUrl }: { name: string; logoUrl: string | null }) {
  const size = 'w-7 h-7 text-[13px]'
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
