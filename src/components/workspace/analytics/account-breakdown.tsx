'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import type { Bucket } from '@/lib/metrics/analytics-buckets'
import { sumSeries } from '@/lib/metrics/analytics-buckets'
import type { TilePart, TileKey } from '@/lib/metrics/analytics-overview'
import type { PerformanceAccount } from '@/lib/metrics/performance'
import { accountTabLabel } from './account-tabs'
import { useAccountKind } from './accounts-table'
import { DASH, formatSigned, PlatformLogo, useCompact, useShortDate } from './analytics-ui'

/**
 * How each account adds up to the selected tile: one ranked row per account,
 * its bar, its number and its share.
 *
 * Under the big chart, and it follows the chart: hovering a bucket narrows the
 * list to that day or week, so a spike says which account made it. It replaces
 * the stacked "Audience growth" chart, where every account was a colour in
 * every bar and none of them could be read.
 */
export function AccountBreakdown({
  tileKey,
  parts,
  accounts,
  days,
  hovered,
  onSelect,
}: {
  tileKey: TileKey
  parts: TilePart[]
  accounts: PerformanceAccount[]
  days: string[]
  hovered: Bucket | null
  onSelect: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v2.byAccount')
  const fmt = useCompact()
  const kind = useAccountKind()
  const shortDate = useShortDate()

  const from = hovered ? days.indexOf(hovered.start) : 0
  const to = hovered ? days.indexOf(hovered.end) + 1 : days.length
  const rows = parts
    .map((p) => {
      const account = accounts.find((a) => a.id === p.accountId)
      return { part: p, account, value: sumSeries(p.pair.current.slice(Math.max(0, from), to)) }
    })
    .filter((r): r is typeof r & { account: PerformanceAccount } => Boolean(r.account))
    .sort((a, b) => (b.value ?? -Infinity) - (a.value ?? -Infinity))

  if (rows.length === 0) return null
  const total = rows.reduce((s, r) => s + Math.max(r.value ?? 0, 0), 0)
  const peak = Math.max(0, ...rows.map((r) => r.value ?? 0))
  const show = (v: number | null) =>
    v === null ? DASH : tileKey === 'followers' ? (formatSigned(v, (n) => fmt(n)) ?? DASH) : fmt(v)
  const when = hovered
    ? hovered.start === hovered.end
      ? shortDate(hovered.start)
      : `${shortDate(hovered.start)} – ${shortDate(hovered.end)}`
    : null

  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-4">
      <h3 className="font-sans text-[13.5px] font-semibold text-ink">
        {when ? t('titleOn', { when }) : t('title')}
      </h3>
      <ul className="flex flex-col">
        {rows.map(({ part, account, value }) => {
          const share = total > 0 && value !== null ? Math.max(value, 0) / total : null
          return (
            <li key={part.accountId}>
              <button
                type="button"
                onClick={() => onSelect(part.accountId)}
                className="grid w-full grid-cols-[minmax(0,180px)_minmax(0,1fr)_64px_44px] items-center gap-3 rounded-[3px] px-2 py-1.5 text-left transition-colors hover:bg-band"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <PlatformLogo platform={account.platform} size={14} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-sans text-[13px] font-semibold leading-tight text-ink">{kind(account)}</span>
                    <span className="truncate font-sans text-[11px] leading-tight text-ink-muted">{accountTabLabel(account)}</span>
                  </span>
                </span>
                <span className="h-2 rounded-[1px] bg-band">
                  <span
                    className="block h-full rounded-[1px] bg-flame"
                    style={{ width: `${peak > 0 && value !== null ? Math.max((Math.max(value, 0) / peak) * 100, value > 0 ? 2 : 0) : 0}%` }}
                  />
                </span>
                <span className="text-right font-sans text-[13px] font-semibold text-ink tabular-nums">{show(value)}</span>
                <span className="text-right font-sans text-[11.5px] text-ink-muted tabular-nums">
                  {share === null ? '' : `${Math.round(share * 100)}%`}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
