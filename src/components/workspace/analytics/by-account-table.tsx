'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ChevronRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { AccountTableRow, AccountTableTotal } from '@/lib/metrics/analytics-overview'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { BOX, SectionHead, StatusChip } from './analytics-cards'
import { accountTabLabel } from './account-tabs'
import { DASH, formatSigned, PlatformLogo, useCompact } from './analytics-ui'
import { Sparkline } from './charts'
import { postTitle } from './post-thumb'

const HEAD = 'font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-ink-muted'
const NUM = 'text-right font-mono text-[12.5px] tabular-nums'
const COLUMNS =
  'grid-cols-[minmax(150px,1.4fr)_minmax(150px,1.3fr)_76px_60px_minmax(90px,1fr)_96px_84px_44px_minmax(150px,1.6fr)_16px]'

/** "impr." beside a reach the total did not add, so the reader sees why. */
export function useBasisUnit() {
  const t = useTranslations('analytics.v3.unit')
  return (basis: ReachBasis) => t(basis === 'reach_30d' ? 'reach30d' : basis)
}

/**
 * Every account as one row of a dense table (Analytics v3, MgB71): status,
 * followers with the window's net change and its trend, what it reached, its
 * engagement, posts and best post. The total row reads the tiles' own
 * figures; see `accountTable`. On a phone each account is a list row.
 */
export function ByAccountTable({
  accounts,
  table,
  seriesById,
  rows,
  days,
  workspaceId,
  onSelect,
}: {
  accounts: PerformanceAccount[]
  table: { rows: AccountTableRow[]; total: AccountTableTotal }
  seriesById: Map<string, AccountSeries>
  rows: PerformanceRow[]
  days: string[]
  workspaceId: string
  onSelect: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v3.byAccount')
  const tc = useTranslations('analytics.v2.c')
  const fmt = useCompact()
  const unit = useBasisUnit()
  const excludedText = useExcludedText()
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const postById = new Map(rows.map((r) => [r.postId, r]))
  const connections = `/workspace/${workspaceId}/connections`

  const signed = (v: number | null) => formatSigned(v, (x) => fmt(x)) ?? DASH
  const netClass = (v: number | null) =>
    v === null || v === 0 ? 'text-ink-faint' : v > 0 ? 'text-ok' : 'text-danger'
  const sparkFor = (id: string) => {
    const byDay = new Map((seriesById.get(id)?.followers?.points ?? []).map((p) => [p.date, p.followers]))
    return days.map((d) => byDay.get(d) ?? null)
  }
  const reconnectButton = (
    <Link href={connections as never} className={flatButtonClass('neutral', 'xs')} onClick={(e) => e.stopPropagation()}>
      {tc('reconnect')}
    </Link>
  )

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={t('title')} note={<span className="hidden md:inline">{t('sub')}</span>} />

      {/* Desktop: the table. */}
      <div className={cn(BOX, 'hidden overflow-x-auto md:block')}>
        <div className="min-w-[1040px]" role="table">
          <div role="row" className={cn('grid items-center gap-x-4 border-b border-rule px-4 py-3', COLUMNS)}>
            <span role="columnheader" className={HEAD}>{t('account')}</span>
            <span role="columnheader" className={HEAD}>{t('status')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('followers')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('days', { days: days.length })}</span>
            <span role="columnheader" className={HEAD}>{t('trend')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('reach')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('engagement')}</span>
            <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('posts')}</span>
            <span role="columnheader" className={HEAD}>{t('bestPost')}</span>
            <span aria-hidden />
          </div>
          {table.rows.map((r) => {
            const account = byId.get(r.accountId)
            if (!account) return null
            const reconnect = r.status === 'reconnect'
            const best = r.bestPostId ? postById.get(r.bestPostId) : undefined
            const spark = sparkFor(r.accountId)
            return (
              <div
                key={r.accountId}
                role="row"
                tabIndex={0}
                onClick={() => onSelect(r.accountId)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onSelect(r.accountId)
                }}
                className={cn(
                  'grid cursor-pointer items-center gap-x-4 border-b border-rule px-4 py-2.5 transition-colors focus:outline-none focus-visible:bg-band',
                  COLUMNS,
                  reconnect ? 'bg-[#FDF4F2] hover:bg-[#FBEDEA]' : 'hover:bg-band/60',
                )}
              >
                <span role="cell" className="flex min-w-0 items-center gap-2">
                  <PlatformLogo platform={account.platform} size={14} />
                  <span className="truncate font-sans text-[13.5px] text-ink">{accountTabLabel(account)}</span>
                </span>
                <span role="cell" className="min-w-0">
                  <StatusChip status={r.status} platform={account.platform} since={account.connectedAt} />
                </span>
                <span role="cell" className={cn(NUM, r.followers === null ? 'text-ink-faint' : 'text-ink')}>{fmt(r.followers)}</span>
                <span role="cell" className={cn(NUM, netClass(r.net))}>{signed(r.net)}</span>
                <span role="cell" className="flex min-w-0 items-center">
                  {reconnect ? reconnectButton : spark.some((v) => v !== null) ? <Sparkline values={spark} className="max-w-[110px]" /> : null}
                </span>
                <span role="cell" className={cn(NUM, r.reach === null ? 'text-ink-faint' : r.reach.counted ? 'text-ink' : 'text-ink-muted')}>
                  {r.reach === null ? DASH : fmt(r.reach.value)}
                  {r.reach && !r.reach.counted && <span className="ml-1 font-sans text-[11px] text-ink-faint">{unit(r.reach.basis)}</span>}
                </span>
                <span role="cell" className={cn(NUM, r.engagement === null ? 'text-ink-faint' : 'text-ink')}>{fmt(r.engagement)}</span>
                <span role="cell" className={cn(NUM, 'text-ink')}>{r.posts}</span>
                <span role="cell" className={cn('line-clamp-2 min-w-0 font-sans text-[13px] leading-[1.3]', best ? 'text-ink' : 'text-ink-faint')}>
                  {best ? postTitle(best, tc('untitled')) : DASH}
                </span>
                <ChevronRight size={14} className="text-ink-faint" aria-hidden />
              </div>
            )
          })}
          <div role="row" className={cn('grid items-center gap-x-4 bg-band/60 px-4 py-3', COLUMNS)}>
            <span role="cell" className="font-sans text-[13.5px] font-medium text-ink">{t('all')}</span>
            <span role="cell" className="font-sans text-[12.5px] text-ink-muted">
              {t('measured', { measured: table.total.measured, total: table.total.accounts })}
            </span>
            <span role="cell" className={cn(NUM, 'font-medium text-ink')}>{fmt(table.total.followers)}</span>
            <span role="cell" className={cn(NUM, netClass(table.total.net))}>{signed(table.total.net)}</span>
            <span role="cell" aria-hidden />
            <span role="cell" className={cn(NUM, 'font-medium text-ink')}>{fmt(table.total.reach)}</span>
            <span role="cell" className={cn(NUM, 'font-medium text-ink')}>{fmt(table.total.engagement)}</span>
            <span role="cell" className={cn(NUM, 'font-medium text-ink')}>{table.total.posts}</span>
            <span role="cell" className="truncate font-sans text-[12.5px] text-ink-muted">
              {table.total.excluded.length ? t('notInReach', { what: excludedText(table.total.excluded) }) : null}
            </span>
            <span aria-hidden />
          </div>
        </div>
      </div>

      {/* Phone: one row per account, followers and the window's change on the right. */}
      <div className="flex flex-col md:hidden">
        <div className="flex justify-end pb-1">
          <span className={HEAD}>{t('followersDays', { days: days.length })}</span>
        </div>
        <ul className="flex flex-col border-t border-rule">
          {table.rows.map((r) => {
            const account = byId.get(r.accountId)
            if (!account) return null
            const reconnect = r.status === 'reconnect'
            return (
              <li key={r.accountId} className="flex items-center gap-3 border-b border-rule py-3">
                <PlatformLogo platform={account.platform} size={16} />
                <button type="button" onClick={() => onSelect(r.accountId)} className="flex min-w-0 flex-1 cursor-pointer flex-col items-start gap-0.5 text-left">
                  <span className="max-w-full truncate font-sans text-[14px] text-ink">{accountTabLabel(account)}</span>
                  <StatusChip status={r.status} platform={account.platform} since={account.connectedAt} />
                </button>
                {reconnect ? (
                  reconnectButton
                ) : (
                  <button type="button" onClick={() => onSelect(r.accountId)} className="flex cursor-pointer items-center gap-2">
                    <span className="flex flex-col items-end gap-0.5">
                      <span className={cn(NUM, r.followers === null ? 'text-ink-faint' : 'text-ink')}>{fmt(r.followers)}</span>
                      <span className={cn(NUM, 'text-[11.5px]', netClass(r.net))}>{signed(r.net)}</span>
                    </span>
                    <ChevronRight size={14} className="text-ink-faint" aria-hidden />
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </div>
    </section>
  )
}

/** "X impressions", "TikTok views and X impressions": what a reach total left out. */
export function useExcludedText() {
  const t = useTranslations('analytics.v3')
  const unitName = useTranslations('analytics.v2.metricLower')
  return (list: Array<{ platform: string; basis: ReachBasis }>) =>
    list
      .map((e) =>
        t('excludedPart', {
          network: getPlatformDisplayName(e.platform),
          metric: unitName(e.basis === 'reach_30d' ? 'reach30d' : e.basis),
        }),
      )
      .join(t('listJoin'))
}
