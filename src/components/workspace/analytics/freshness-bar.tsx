'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Check, History, Loader2, RefreshCw, TriangleAlert } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { PerformanceAccount } from '@/lib/metrics/performance-core'
import { freshnessState, minutesUntil } from '@/lib/metrics/freshness-state'

/**
 * One line under the analytics header: "Updated 2 hours ago · Refresh"
 * (Pencil "Analytics · Account · Freshness + Refresh" and "Freshness bar ·
 * States").
 */
export function FreshnessBar({
  updatedAt,
  accounts,
  refreshing,
  onRefresh,
  connectionsHref,
}: {
  /** When the numbers on screen were last read (ISO), or null when never. */
  updatedAt: string | null
  /** The accounts on screen: one account, or every account of the workspace. */
  accounts: PerformanceAccount[]
  refreshing: boolean
  onRefresh: () => void
  connectionsHref: string
}) {
  const t = useTranslations('analytics.v2.freshness')
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])

  const state = freshnessState(accounts, now)
  const broken = accounts.filter((a) => a.isActive && a.needsReconnect)
  const single = accounts.length === 1 ? accounts[0] : null

  const age = (() => {
    if (!updatedAt) return t('never')
    const minutes = Math.floor((now - Date.parse(updatedAt)) / 60_000)
    if (minutes < 1) return t('justNow')
    if (minutes < 60) return t('minutes', { minutes })
    if (minutes < 24 * 60) return t('hours', { hours: Math.floor(minutes / 60) })
    return t('days', { days: Math.floor(minutes / (24 * 60)) })
  })()

  const brokenNames = broken.map((a) => getPlatformDisplayName(a.platform)).filter((n, i, all) => all.indexOf(n) === i)
  const error = !refreshing && broken.length > 0
  const dot = <span className="text-ink-warm" aria-hidden>·</span>

  let left: React.ReactNode
  let Icon = History
  let iconClass = 'text-ink-warm'
  if (refreshing) {
    Icon = Loader2
    iconClass = 'animate-spin text-[#C2410C]'
    left = <span className="text-ink">{single ? t('reading', { network: getPlatformDisplayName(single.platform) }) : t('readingAll')}</span>
  } else if (state.kind === 'xOnly') {
    left = <span>{t('xOnly')}</span>
  } else if (error) {
    Icon = TriangleAlert
    iconClass = 'text-danger'
    left = (
      <>
        <span>{t('except', { age, networks: brokenNames.join(', ') })}</span>
        {dot}
        <Link href={connectionsHref} className="font-semibold text-danger underline-offset-2 hover:underline">
          {t('reconnect', { network: brokenNames.length === 1 ? brokenNames[0] : t('accounts') })}
        </Link>
      </>
    )
  } else if (state.kind === 'resting') {
    Icon = Check
    iconClass = 'text-ok'
    left = (
      <>
        <span>{age}</span>
        {dot}
        <span className="text-ink-warm">{t('again', { minutes: minutesUntil(state.until, now) })}</span>
      </>
    )
  } else {
    left = (
      <>
        <span>{age}</span>
        {state.kind === 'ready' && (
          <>
            {dot}
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 font-semibold text-[#C2410C] underline-offset-2 hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              {t('refresh')}
            </button>
          </>
        )}
      </>
    )
  }

  const note = refreshing
    ? t('fewSeconds')
    : state.kind === 'xOnly'
      ? t('noRefresh')
      : single
        ? t('note', { network: getPlatformDisplayName(single.platform), minutes: single.platform === 'linkedin' ? 60 : 15 })
        : t('noteAll')

  return (
    <div
      role="status"
      className={cn(
        'flex items-center justify-between gap-4 rounded-lg border px-3.5 py-2.5 font-sans text-[13px] text-ink-soft',
        error ? 'border-[#F0CFC9] bg-[#FBEDEA]' : 'border-rule bg-band',
      )}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <Icon className={cn('h-3.5 w-3.5 shrink-0', iconClass)} aria-hidden />
        {left}
      </div>
      <span className="hidden shrink-0 text-[12px] text-ink-warm md:inline">{note}</span>
    </div>
  )
}
