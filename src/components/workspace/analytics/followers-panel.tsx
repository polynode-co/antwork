'use client'

import * as React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
import type { FollowerAccountSeries } from '@/lib/metrics/follower-series'
import { ChartTooltip } from '@/components/workspace/analytics/chart-tooltip'

/**
 * Followers per connected account: today's count (or the last one in the
 * range), its change since the first count in the range, and a small line.
 *
 * Counts are snapshotted once a day, so a fresh connection has one point and
 * says "Collecting since"; an account the platform will not count for us shows
 * a dash and the reason, never a 0.
 */
export function FollowersPanel({ accounts }: { accounts: FollowerAccountSeries[] }) {
  const t = useTranslations('analytics.followers')
  if (accounts.length === 0) return null

  return (
    <section className="flex min-w-0 flex-col gap-[14px] rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)]">
      <div className="flex flex-col gap-1">
        <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
        <p className="font-sans text-[12px] text-ink-muted">{t('subtitle')}</p>
      </div>
      <ul className="flex flex-col divide-y divide-rule">
        {accounts.map((account) => (
          <FollowerRow key={account.accountId} account={account} />
        ))}
      </ul>
    </section>
  )
}

const shortDate = (key: string) =>
  new Date(`${key}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })

function FollowerRow({ account }: { account: FollowerAccountSeries }) {
  const t = useTranslations('analytics.followers')
  const logo = getPlatformLogo(account.platform)
  const measured = account.current !== null

  const note = !measured
    ? t(`reason.${account.state === 'not_collected' ? 'not_collected' : (account.reason ?? 'platform_error')}`)
    : account.points.length < 2 && account.currentDate
      ? t('firstReading', { date: shortDate(account.currentDate) })
      : account.collectingSince
        ? t('collectingSince', { date: shortDate(account.collectingSince) })
        : account.approximate
          ? t('approximate')
          : null

  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_auto]">
      <div className="flex min-w-0 items-center gap-2.5">
        {logo && <Image src={logo} alt="" width={16} height={16} className="shrink-0" />}
        <div className="flex min-w-0 flex-col">
          <span className="truncate font-sans text-[13px] font-semibold text-ink">
            {account.accountName || getPlatformDisplayName(account.platform)}
          </span>
          {account.accountHandle && (
            <span className="truncate font-sans text-[11px] text-ink-muted">{account.accountHandle}</span>
          )}
        </div>
      </div>

      <div className="order-last col-span-2 min-w-0 sm:order-none sm:col-span-1">
        {account.points.length > 1 ? (
          <Sparkline points={account.points} />
        ) : (
          note && <p className="font-sans text-[11px] text-ink-muted">{note}</p>
        )}
        {account.points.length > 1 && note && (
          <p className="mt-1 font-sans text-[11px] text-ink-muted">{note}</p>
        )}
      </div>

      <div className="flex flex-col items-end">
        <span className="font-mono text-[18px] font-semibold leading-none text-ink tabular-nums">
          {measured ? (account.current as number).toLocaleString() : '—'}
        </span>
        {account.change !== null && account.startDate && (
          <span
            className={cn(
              'mt-1 font-mono text-[10px] tabular-nums',
              account.change > 0 ? 'text-flame' : 'text-ink-muted',
            )}
          >
            {account.change === 0
              ? t('noChange', { date: shortDate(account.startDate) })
              : t('change', {
                  change: `${account.change > 0 ? '+' : '−'}${Math.abs(account.change).toLocaleString()}`,
                  date: shortDate(account.startDate),
                })}
          </span>
        )}
      </div>
    </li>
  )
}

/** A line over the window's counts, scaled to its own min and max. */
function Sparkline({ points }: { points: FollowerAccountSeries['points'] }) {
  const t = useTranslations('analytics.followers')
  const [hovered, setHovered] = React.useState<number | null>(null)
  const values = points.map((p) => p.followers)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const span = max - min || 1
  const x = (i: number) => (points.length === 1 ? 50 : (i / (points.length - 1)) * 100)
  const y = (v: number) => (max === min ? 50 : 90 - ((v - min) / span) * 80)
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)},${y(p.followers).toFixed(2)}`).join(' ')
  const active = hovered === null ? null : points[hovered]

  return (
    <div
      className="relative h-[36px] w-full"
      onMouseLeave={() => setHovered(null)}
      onMouseMove={(e) => {
        const rect = e.currentTarget.getBoundingClientRect()
        const ratio = rect.width > 0 ? (e.clientX - rect.left) / rect.width : 0
        setHovered(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))))
      }}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible" aria-hidden>
        <path d={path} fill="none" className="stroke-flame" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      </svg>
      {active && hovered !== null && (
        <div className="absolute top-0 h-full" style={{ left: `${x(hovered)}%` }}>
          <span
            className="absolute h-[7px] w-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-flame"
            style={{ top: `${y(active.followers)}%` }}
          />
          <ChartTooltip index={hovered} count={points.length}>
            <div className="font-mono text-[10px] font-semibold text-ink tabular-nums">{shortDate(active.date)}</div>
            <div className="font-sans text-[11px] text-ink-muted">
              {t('tooltip', { followers: active.followers })}
            </div>
          </ChartTooltip>
        </div>
      )}
    </div>
  )
}
