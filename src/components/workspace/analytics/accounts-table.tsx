'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { sumSeries } from '@/lib/metrics/analytics-buckets'
import {
  accountStatus,
  reachFieldFor,
  rowsTotal,
  type AccountStatus,
} from '@/lib/metrics/analytics-overview'
import { keyMetricFor, preferredKeyMetric, rowMetricValue } from '@/lib/metrics/key-metric'
import { accountTabLabel } from './account-tabs'
import { AnalyticsPanel, DASH, formatSigned, keyMetricBasis, PlatformLogo, useCompact, useMetricLabel, useShortDate } from './analytics-ui'

const CHIP: Record<AccountStatus, string> = {
  live: 'bg-[#E8F3EC] text-ok',
  review: 'bg-[#FFF6E5] text-[#9A6700]',
  scope: 'bg-[#FFF6E5] text-[#9A6700]',
  followersUnsupported: 'bg-band text-ink-soft',
  collecting: 'bg-band text-ink-soft',
  reconnect: 'bg-[#FDECEA] text-danger',
  disconnected: 'bg-band text-ink-muted',
}

/** "LinkedIn page" vs "LinkedIn": the two report different things. */
export function useAccountKind() {
  const t = useTranslations('analytics.v2.accounts')
  return (account: Pick<PerformanceAccount, 'platform' | 'accountType'>) =>
    account.platform === 'linkedin' && account.accountType === 'organization'
      ? t('linkedinPage')
      : getPlatformDisplayName(account.platform)
}

/** The status chip, shared by the table and the account header. */
export function StatusChip({ status, platform, since }: { status: AccountStatus; platform: string; since?: string | null }) {
  const t = useTranslations('analytics.v2.status')
  const shortDate = useShortDate()
  const text =
    status === 'review'
      ? t(platform === 'instagram' || platform === 'threads' ? 'reviewMeta' : 'review')
      : status === 'scope'
        ? t('scope', { platform: getPlatformDisplayName(platform) })
        : status === 'collecting' && since
          ? t('collectingSince', { date: shortDate(since) })
          : t(status)
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-1 font-sans text-[11.5px]', CHIP[status])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {text}
    </span>
  )
}

/**
 * Every account on one line, each judged by what matters on its own network
 * (the same ranking the drafting agent uses), never by one cross-network
 * number. A row opens that account's tab.
 */
export function AccountsTable({
  accounts,
  rows,
  series,
  onSelect,
  actions,
}: {
  accounts: PerformanceAccount[]
  rows: Map<string, PerformanceRow[]>
  series: Map<string, AccountSeries>
  onSelect: (accountId: string) => void
  actions?: React.ReactNode
}) {
  const t = useTranslations('analytics.v2.accounts')
  const fmt = useCompact()
  const label = useMetricLabel()
  const kind = useAccountKind()

  const head = 'flex h-[34px] items-center border-r border-rule px-3.5 font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-muted last:border-r-0'
  const cell = 'flex min-h-[58px] items-center gap-2 border-r border-rule px-3.5 last:border-r-0'
  const cols = 'grid grid-cols-[220px_150px_210px_130px_minmax(180px,1fr)_220px]'

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')} actions={actions}>
      <div className="overflow-x-auto">
        <div className="min-w-[1110px]">
          <div className={cn(cols, 'border-b border-rule')}>
            {(['account', 'followers', 'matters', 'reach', 'bestPost', 'status'] as const).map((key) => (
              <span key={key} className={head}>
                {t(key)}
              </span>
            ))}
          </div>
          {accounts.map((account) => {
            const accountRows = rows.get(account.id) ?? []
            const s = series.get(account.id)
            const followers = s?.followers ?? null
            const gains = s && s.followerGains.current.some((v) => v !== null) ? sumSeries(s.followerGains.current) : null
            const metric = keyMetricFor(account.platform, accountRows)
            const matters = metric ? rowsTotal(accountRows, metric) : { total: null, posts: 0 }
            const reach = s ? reachFieldFor(s) : null
            const reachTotal = reach && s ? sumSeries(s.metrics[reach.field]?.current ?? []) : null
            const best = metric
              ? [...accountRows]
                  .filter((r) => rowMetricValue(r, metric) !== null)
                  .sort((a, b) => (rowMetricValue(b, metric) as number) - (rowMetricValue(a, metric) as number))[0]
              : undefined
            const status = accountStatus(account, accountRows, followers)

            return (
              <button
                key={account.id}
                type="button"
                onClick={() => onSelect(account.id)}
                disabled={!account.isActive}
                className={cn(cols, 'w-full border-b border-rule text-left transition-colors last:border-b-0 hover:bg-band disabled:cursor-default disabled:hover:bg-transparent')}
              >
                <span className={cell}>
                  <PlatformLogo platform={account.platform} size={16} />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-sans text-[13.5px] text-ink">{accountTabLabel(account)}</span>
                    <span className="font-mono text-[10.5px] uppercase text-ink-muted">{kind(account)}</span>
                  </span>
                </span>
                <span className={cell}>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-sans text-[13.5px] text-ink tabular-nums">{fmt(followers?.current ?? null)}</span>
                    {gains !== null && (
                      <span className={cn('font-mono text-[10.5px]', gains > 0 ? 'text-ok' : 'text-ink-muted')}>
                        {t('change', { change: formatSigned(gains, (v) => fmt(v)) ?? '' })}
                      </span>
                    )}
                  </span>
                </span>
                <span className={cell}>
                  <span className="flex flex-col gap-0.5">
                    <span className="font-sans text-[13.5px] text-ink">
                      {matters.total === null
                        ? DASH
                        : `${fmt(matters.total, metric ?? undefined)} ${metric === 'watchTimeSeconds' ? t('watched') : label(metric ?? preferredKeyMetric(account.platform), keyMetricBasis(account.platform, metric ?? preferredKeyMetric(account.platform)), true)}`}
                    </span>
                    <span className="font-mono text-[10.5px] text-ink-muted">
                      {matters.total === null
                        ? label(preferredKeyMetric(account.platform), keyMetricBasis(account.platform, preferredKeyMetric(account.platform)), true)
                        : t('fromPosts', { count: matters.posts })}
                    </span>
                  </span>
                </span>
                <span className={cell}>
                  <span className="font-sans text-[13.5px] text-ink">
                    {reachTotal === null ? DASH : `${fmt(reachTotal)} ${label('impressions', reach?.basis, true)}`}
                  </span>
                </span>
                <span className={cell}>
                  <span className={cn('line-clamp-2 font-sans text-[13px]', best ? 'text-ink' : 'text-ink-muted')}>
                    {best ? best.text || t('untitled') : DASH}
                  </span>
                </span>
                <span className={cell}>
                  <StatusChip status={status} platform={account.platform} since={account.connectedAt} />
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </AnalyticsPanel>
  )
}
