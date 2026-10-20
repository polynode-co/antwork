'use client'

import { TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'
import { formatDuration } from '@/lib/metrics/format-duration'
import {
  averageWatchSeconds,
  ENGAGEMENT_FIELDS,
  isSummable,
  sumCells,
  supportsRate,
  type MetricCell,
  type ReachBasis,
} from '@/lib/metrics/metric-model'
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'

/** Secondary tiles, in reading order. `unsupported` cells are left out entirely. */
const TILE_FIELDS: Array<{ field: CumulativeMetricField; labelKey: string }> = [
  { field: 'likes', labelKey: 'metricsLikes' },
  { field: 'comments', labelKey: 'metricsComments' },
  { field: 'shares', labelKey: 'metricsShares' },
  { field: 'saves', labelKey: 'metricsSaves' },
  { field: 'bookmarks', labelKey: 'metricsBookmarks' },
  { field: 'clicks', labelKey: 'metricsClicks' },
  { field: 'linkClicks', labelKey: 'metricsLinkClicks' },
  { field: 'profileVisits', labelKey: 'metricsProfileVisits' },
  { field: 'follows', labelKey: 'metricsFollows' },
  { field: 'reach', labelKey: 'metricsReach' },
  { field: 'watchTimeSeconds', labelKey: 'metricsWatchTime' },
]

function percent(part: number, whole: number): string {
  const v = (part / whole) * 100
  return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`
}

/**
 * The published state's headline: the reach number large, how it compares with
 * the account's usual, then every other counter the platform reports.
 *
 * Everything renders from `MetricCell`s, so a field the platform does not
 * expose never appears, a carried-forward value is marked stale, and nothing
 * unmeasured is drawn as 0.
 */
export function PerformanceBand({
  cells,
  platformName,
  usual,
  peers,
}: {
  cells: Record<CumulativeMetricField, MetricCell>
  platformName: string
  usual: number | null
  peers: number
}) {
  const t = useTranslations('posts.details')
  // The headline number is shown in full; the tiles abbreviate.
  const locale = useLocale()
  const reach = cells.impressions
  const basis: ReachBasis = reach.basis ?? 'impressions'
  const basisLabel = t(`basis.${basis}`)
  const reachValue = isSummable(reach) ? reach.value : null

  const tiles = TILE_FIELDS.filter(({ field }) => cells[field].state !== 'unsupported')
  const engagement = sumCells(ENGAGEMENT_FIELDS.map((f) => cells[f]).filter((c) => c.state !== 'unsupported'))
  // A rate needs a real denominator and every component measured; a partial
  // numerator would understate it.
  const rate =
    reachValue && supportsRate(basis) && engagement.total !== null && engagement.skipped === 0
      ? percent(engagement.total, reachValue)
      : null

  // Seconds per view, only over a `views` denominator. See `averageWatchSeconds`.
  const avgWatch = averageWatchSeconds(cells.watchTimeSeconds, reach)

  const ratio = reachValue !== null && usual ? reachValue / usual : null
  const comparison =
    ratio === null ? null
    : ratio >= 1.1 ? { tone: 'up' as const, text: t('vsUsualUp', { ratio: ratio.toFixed(1) }) }
    : ratio <= 0.9 ? { tone: 'down' as const, text: t('vsUsualDown', { pct: Math.round((1 - ratio) * 100) }) }
    : { tone: 'same' as const, text: t('vsUsualSame') }

  return (
    <div className="flex flex-col md:flex-row bg-band border-b-[1.5px] border-ink">
      <div className="md:w-[270px] shrink-0 flex flex-col gap-1.5 px-4 sm:px-6 py-[18px] border-b md:border-b-0 md:border-r border-rule">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">{basisLabel}</span>
        <div className="flex flex-wrap items-end gap-2.5">
          <span
            className={cn(
              'font-ibm-plex text-[34px] leading-none font-semibold tabular-nums',
              reachValue === null ? 'text-[#D8D3C9]' : 'text-ink',
              reach.state === 'unreadable' && 'underline decoration-dotted underline-offset-4'
            )}
            title={reach.state === 'unreadable' && reach.asOf ? t('staleValue', { date: reach.asOf.slice(0, 10) }) : undefined}
          >
            {reach.value !== null ? reach.value.toLocaleString(locale) : '—'}
          </span>
          {comparison && (
            <span
              className={cn(
                'flex items-center gap-1 px-1.5 py-[3px] rounded-[3px] font-mono text-[10.5px] font-semibold',
                comparison.tone === 'up' ? 'bg-[#E6F2E9] text-ok' : comparison.tone === 'down' ? 'bg-[#FBEDEA] text-danger' : 'bg-paper text-ink-soft'
              )}
            >
              {comparison.tone === 'up' ? <TrendingUp className="w-3 h-3" /> : comparison.tone === 'down' ? <TrendingDown className="w-3 h-3" /> : <Minus className="w-3 h-3" />}
              {comparison.text}
            </span>
          )}
        </div>
        <span
          className="font-sans text-[11.5px] text-ink-muted"
          title={reach.state === 'awaiting_permission' ? t('awaitingPermission', { platform: platformName }) : undefined}
        >
          {comparison ? t('vsUsualNote', { count: peers, platform: platformName })
            : reach.state === 'awaiting_permission' ? t('notAvailableYet')
            : reachValue === null ? t('notMeasured') : null}
        </span>
      </div>

      <div className="flex-1 grid grid-cols-3 sm:grid-cols-5 gap-y-4 px-4 sm:px-6 py-[18px]">
        {tiles.map(({ field, labelKey }) => {
          const cell = cells[field]
          return (
            <div key={field} className="flex flex-col gap-[5px] min-w-0">
              <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#8C857D] truncate">{t(labelKey)}</span>
              <span
                className={cn(
                  'font-ibm-plex text-[20px] font-semibold tabular-nums',
                  cell.value === null ? 'text-[#D8D3C9]' : 'text-ink',
                  cell.state === 'unreadable' && 'underline decoration-dotted underline-offset-4'
                )}
                title={cell.state === 'unreadable' && cell.asOf ? t('staleValue', { date: cell.asOf.slice(0, 10) }) : undefined}
              >
                {cell.value === null ? '—'
                  : field === 'watchTimeSeconds' ? formatDuration(cell.value)
                  : formatMetricNumber(cell.value)}
              </span>
              <span
                className="font-sans text-[11px] text-ink-muted truncate"
                title={cell.state === 'awaiting_permission' ? t('awaitingPermission', { platform: platformName }) : undefined}
              >
                {cell.state === 'awaiting_permission' ? t('notAvailableYet')
                  : field === 'watchTimeSeconds'
                    ? avgWatch !== null ? t('avgWatch', { seconds: formatDuration(avgWatch) }) : ' '
                  : isSummable(cell) && reachValue ? t('ofViews', { pct: percent(cell.value, reachValue), basis: basisLabel.toLowerCase() }) : ' '}
              </span>
            </div>
          )
        })}
        {rate && (
          <div className="flex flex-col gap-[5px] min-w-0">
            <span className="font-mono text-[9.5px] font-semibold uppercase tracking-[0.1em] text-[#8C857D] truncate">{t('engagementRate')}</span>
            <span className="font-ibm-plex text-[20px] font-semibold tabular-nums text-flame">{rate}</span>
            <span className="font-sans text-[11px] text-ink-muted truncate">{t('ofReachRate', { basis: basisLabel.toLowerCase() })}</span>
          </div>
        )}
      </div>
    </div>
  )
}
