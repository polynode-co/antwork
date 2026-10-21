'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Sparkles } from 'lucide-react'
import { SERIES_COLORS } from '@/components/ui/app-surface'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import { gapFor } from '@/lib/metrics/chart-axis'
import { addDays } from '@/lib/platforms/common/daily'
import { ChartTooltip } from './chart-tooltip'
import { accountTabLabel } from './account-tabs'
import { AnalyticsPanel, formatSigned, PlatformLogo, useCompact, useShortDate } from './analytics-ui'

/**
 * Followers across every account: the total, its net change, and the new
 * followers each day stacked by account.
 *
 * A day's bar is the followers GAINED that day, from the daily counts. A day
 * whose count was not taken is a gap, not a zero. Losses are not drawn below
 * the axis (a stacked bar cannot show a net), but the tooltip states the net.
 */
export function AudienceGrowth({
  series,
  accounts,
  days,
  rows,
}: {
  series: AccountSeries[]
  accounts: PerformanceAccount[]
  days: string[]
  rows: PerformanceRow[]
}) {
  const t = useTranslations('analytics.v2.growth')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const [hovered, setHovered] = React.useState<number | null>(null)

  const counted = series.filter((s) => s.followers && s.followers.current !== null)
  const colorFor = (accountId: string) =>
    SERIES_COLORS[Math.max(0, counted.findIndex((s) => s.accountId === accountId)) % SERIES_COLORS.length]
  const meta = (id: string) => accounts.find((a) => a.id === id)

  const total = counted.length ? counted.reduce((sum, s) => sum + (s.followers?.current ?? 0), 0) : null
  const net = counted.some((s) => s.followerGains.current.some((v) => v !== null))
    ? counted.reduce((sum, s) => sum + s.followerGains.current.reduce<number>((a, v) => a + (v ?? 0), 0), 0)
    : null

  const perDay = days.map((_, i) =>
    counted.map((s) => ({ accountId: s.accountId, value: s.followerGains.current[i] })),
  )
  const dayTotals = perDay.map((parts) =>
    parts.some((p) => p.value !== null) ? parts.reduce((sum, p) => sum + (p.value ?? 0), 0) : null,
  )
  const peak = Math.max(0, ...perDay.map((parts) => parts.reduce((sum, p) => sum + Math.max(p.value ?? 0, 0), 0)))

  // The best day, and the post that went out that day or the day before.
  const bestIndex = dayTotals.reduce<number | null>(
    (best, v, i) => (v !== null && v > 0 && (best === null || v > (dayTotals[best] as number)) ? i : best),
    null,
  )
  const bestNote = (() => {
    if (bestIndex === null) return null
    const day = days[bestIndex]
    const before = addDays(day, -1)
    const post = rows.find((r) => {
      const key = r.publishedAt?.slice(0, 10)
      return key === before || key === day
    })
    const change = formatSigned(dayTotals[bestIndex], (v) => fmt(v)) ?? ''
    return post?.text
      ? t('bestDayAfter', { date: shortDate(day), change, post: post.text.slice(0, 48).trim().replace(/[.!?…]+$/, '') })
      : t('bestDay', { date: shortDate(day), change })
  })()

  const collectingSince = counted.map((s) => s.followers?.collectingSince).filter(Boolean).sort()[0] as string | undefined
  const ticks = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor((days.length * 3) / 4), days.length - 1]
    .filter((v, i, list) => list.indexOf(v) === i && days[v])

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')} className="w-full">
      <div className="flex flex-col gap-3.5 px-4 py-[18px] sm:px-5">
        <div className="flex flex-wrap items-end gap-x-7 gap-y-3">
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">{t('total')}</span>
            <div className="flex items-baseline gap-2.5">
              <span className="font-ibm-plex text-[34px] font-light leading-none tracking-[-0.03em] text-ink tabular-nums">
                {fmt(total)}
              </span>
              {net !== null && (
                <span className={net > 0 ? 'font-mono text-[11.5px] text-ok' : 'font-mono text-[11.5px] text-ink-muted'}>
                  {t('change', { change: formatSigned(net, (v) => fmt(v)) ?? '', days: days.length })}
                </span>
              )}
            </div>
          </div>
          <ul className="flex flex-wrap items-center gap-x-[18px] gap-y-2">
            {counted.map((s) => {
              // The same daily gains the bars and the total add up, so the
              // legend cannot disagree with the chart beside it.
              const change = s.followerGains.current.some((v) => v !== null)
                ? s.followerGains.current.reduce<number>((a, v) => a + (v ?? 0), 0)
                : null
              return (
                <li key={s.accountId} className="flex items-center gap-1.5" title={meta(s.accountId)?.name}>
                  <span className="h-2 w-2 rounded-[1px]" style={{ backgroundColor: colorFor(s.accountId) }} aria-hidden />
                  <PlatformLogo platform={s.platform} size={13} />
                  <span className="sr-only">{meta(s.accountId) ? accountTabLabel(meta(s.accountId)!) : s.platform}</span>
                  <span className="font-sans text-[12.5px] text-ink tabular-nums">{fmt(s.followers?.current ?? null)}</span>
                  {change !== null && (
                    <span className={change > 0 ? 'font-mono text-[11px] text-ok' : 'font-mono text-[11px] text-ink-muted'}>
                      {formatSigned(change, (v) => fmt(v))}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </div>

        {counted.length === 0 ? (
          <p className="py-8 text-center font-sans text-[13px] text-ink-muted">{t('empty')}</p>
        ) : (
          <>
            <div
              className="relative flex h-[150px] w-full items-end border-b border-rule"
              style={{ gap: gapFor(days.length) }}
              onMouseLeave={() => setHovered(null)}
            >
              {perDay.map((parts, i) => (
                <div
                  key={days[i]}
                  className="relative flex h-full min-w-0 flex-1 flex-col-reverse"
                  onMouseEnter={() => setHovered(i)}
                >
                  {dayTotals[i] === null ? (
                    <span className="h-[2px] w-full bg-rule" />
                  ) : (
                    parts.map((p) =>
                      (p.value ?? 0) > 0 ? (
                        <span
                          key={p.accountId}
                          className="w-full"
                          style={{
                            height: `${peak > 0 ? ((p.value as number) / peak) * 100 : 0}%`,
                            backgroundColor: colorFor(p.accountId),
                          }}
                        />
                      ) : null,
                    )
                  )}
                  {hovered === i && (
                    <ChartTooltip index={i} count={days.length}>
                      <div className="font-mono text-[10px] font-semibold text-ink tabular-nums">{shortDate(days[i])}</div>
                      {dayTotals[i] === null ? (
                        <div className="font-sans text-[11px] text-ink-muted">{t('notCounted')}</div>
                      ) : (
                        parts
                          .filter((p) => p.value !== null)
                          .map((p) => (
                            <div key={p.accountId} className="flex items-center gap-1.5 font-sans text-[11px] text-ink-soft">
                              <PlatformLogo platform={counted.find((s) => s.accountId === p.accountId)?.platform ?? ''} size={11} />
                              {formatSigned(p.value, (v) => fmt(v))}
                            </div>
                          ))
                      )}
                    </ChartTooltip>
                  )}
                </div>
              ))}
            </div>
            <div className="relative h-3">
              {ticks.map((i) => (
                <span
                  key={i}
                  className="absolute font-mono text-[9.5px] uppercase text-ink-muted"
                  style={
                    i === days.length - 1
                      ? { right: 0 }
                      : { left: `${(i / Math.max(days.length - 1, 1)) * 100}%`, transform: i === 0 ? undefined : 'translateX(-50%)' }
                  }
                >
                  {shortDate(days[i])}
                </span>
              ))}
            </div>
            {(bestNote || collectingSince) && (
              <p className="flex items-start gap-2 bg-flame-tint px-2.5 py-2 font-sans text-[12.5px] leading-[1.45] text-ink">
                <Sparkles size={14} className="mt-px shrink-0 text-flame" aria-hidden />
                <span>
                  {bestNote ?? t('noGains')}
                  {collectingSince && ` ${t('collectingSince', { date: shortDate(collectingSince) })}`}
                </span>
              </p>
            )}
          </>
        )}
      </div>
    </AnalyticsPanel>
  )
}
