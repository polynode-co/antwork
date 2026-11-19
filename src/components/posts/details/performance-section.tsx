'use client'

import { Info, TrendingDown, TrendingUp, Minus } from 'lucide-react'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { formatDuration } from '@/lib/metrics/format-duration'
import {
  ENGAGEMENT_FIELDS,
  isSummable,
  sumCells,
  supportsRate,
  type MetricCell,
  type ReachBasis,
} from '@/lib/metrics/metric-model'
import type { ReachDay } from '@/lib/metrics/post-reach-series'
import type { CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import { formatList } from './post-view'

/** Tiles under the headline, in reading order. `unsupported` cells are left out. */
const TILE_FIELDS: Array<{ field: CumulativeMetricField; labelKey: string }> = [
  { field: 'likes', labelKey: 'metricsLikes' },
  { field: 'comments', labelKey: 'metricsComments' },
  { field: 'shares', labelKey: 'metricsShares' },
  // X only, and already inside shares (reposts + quotes).
  { field: 'quotes', labelKey: 'metricsQuotes' },
  { field: 'saves', labelKey: 'metricsSaves' },
  { field: 'bookmarks', labelKey: 'metricsBookmarks' },
  { field: 'clicks', labelKey: 'metricsClicks' },
  { field: 'linkClicks', labelKey: 'metricsLinkClicks' },
  { field: 'reach', labelKey: 'metricsReach' },
  { field: 'profileVisits', labelKey: 'metricsProfileVisits' },
  { field: 'follows', labelKey: 'metricsFollows' },
  { field: 'watchTimeSeconds', labelKey: 'metricsWatchTime' },
]

/**
 * Counters worth naming when the platform does not report them, so a reader
 * looking for them learns why rather than assuming zero. Watch time on a photo
 * is not worth a sentence.
 */
const NAMED_WHEN_MISSING: CumulativeMetricField[] = ['linkClicks', 'clicks', 'shares', 'saves']

function percent(part: number, whole: number): string {
  const v = (part / whole) * 100
  return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`
}

/**
 * The published state's Performance card, in the side rail (Pencil "Post
 * details · Post first · Published"): the headline number with how it
 * compares with the account's usual and the engagement rate, the first seven
 * days as bars under it, then every other counter the platform reports, two
 * to a row on desktop.
 *
 * Everything renders from `MetricCell`s, so a field the platform does not
 * expose never appears, a carried-forward value is marked stale, and nothing
 * unmeasured is drawn as 0.
 */
export function PerformanceSection({
  cells,
  platformName,
  usual,
  peers,
  series,
  age,
}: {
  cells: Record<CumulativeMetricField, MetricCell>
  platformName: string
  usual: number | null
  peers: number
  series: ReachDay[] | null
  /** The post's day of life today (0 = publish day), for the chart's "still counting". */
  age: number | null
}) {
  const t = useTranslations('posts.details')
  const tp = useTranslations('posts.details.page')
  const locale = useLocale()
  const reach = cells.impressions
  const basis: ReachBasis = reach.basis ?? 'impressions'
  const basisLabel = t(`basis.${basis}`)
  const reachValue = isSummable(reach) ? reach.value : null

  const tiles = TILE_FIELDS.filter(({ field }) => cells[field].state !== 'unsupported')
  const missing = NAMED_WHEN_MISSING.filter((f) => cells[f].state === 'unsupported')
  const engagement = sumCells(ENGAGEMENT_FIELDS.map((f) => cells[f]).filter((c) => c.state !== 'unsupported'))
  // A rate needs a real denominator and every component measured; a partial
  // numerator would understate it.
  const rate =
    reachValue && supportsRate(basis) && engagement.total !== null && engagement.skipped === 0
      ? percent(engagement.total, reachValue)
      : null

  const ratio = reachValue !== null && usual ? reachValue / usual : null
  const comparison =
    ratio === null ? null
    : ratio >= 1.1 ? { tone: 'up' as const, text: t('vsUsualUp', { ratio: ratio.toFixed(1) }) }
    : ratio <= 0.9 ? { tone: 'down' as const, text: t('vsUsualDown', { pct: Math.round((1 - ratio) * 100) }) }
    : { tone: 'same' as const, text: t('vsUsualSame') }

  const label = (field: CumulativeMetricField) => t(TILE_FIELDS.find((f) => f.field === field)!.labelKey)
  const missingNote =
    missing.length > 0
      ? tp('notReported', {
          fields: formatList(
            locale,
            missing.map((f, i) => (i === 0 ? label(f) : label(f).toLowerCase())),
          ),
          count: missing.length,
          platform: platformName,
        })
      : null

  return (
    <div className="flex flex-col bg-white border border-rule rounded-[6px] overflow-hidden">
      <div className="flex flex-col">
        <div className="flex flex-col gap-1.5 px-5 py-[18px] border-b border-rule">
          <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-muted">{basisLabel}</span>
          <span
            className={cn(
              'font-ibm-plex font-light text-[40px] leading-none tabular-nums',
              reachValue === null ? 'text-rule-strong' : 'text-ink',
              reach.state === 'unreadable' && 'underline decoration-dotted underline-offset-4',
            )}
            title={reach.state === 'unreadable' && reach.asOf ? t('staleValue', { date: reach.asOf.slice(0, 10) }) : undefined}
          >
            {reach.value !== null ? reach.value.toLocaleString(locale) : '—'}
          </span>
          {comparison && (
            <span
              className={cn(
                'flex items-center gap-1 font-sans text-[12.5px]',
                comparison.tone === 'up' ? 'text-ok' : comparison.tone === 'down' ? 'text-danger' : 'text-ink-soft',
              )}
            >
              {comparison.tone === 'up' ? <TrendingUp className="w-3.5 h-3.5" /> : comparison.tone === 'down' ? <TrendingDown className="w-3.5 h-3.5" /> : <Minus className="w-3.5 h-3.5" />}
              {comparison.text}
            </span>
          )}
          <span
            className="font-sans text-[12px] leading-[1.45] text-ink-soft"
            title={reach.state === 'awaiting_permission' ? t('awaitingPermission', { platform: platformName }) : undefined}
          >
            {comparison ? t('vsUsualNote', { count: peers, platform: platformName })
              : reach.state === 'awaiting_permission' ? t('notAvailableYet')
              : reachValue === null ? t('notMeasured') : null}
          </span>
          {rate && (
            <span className="flex items-baseline gap-2 pt-3">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-muted">{t('engagementRate')}</span>
              <span className="font-mono text-[12.5px] text-ink tabular-nums">{rate}</span>
              <span className="font-sans text-[12px] text-ink-soft">{t('ofReachRate', { basis: basisLabel.toLowerCase() })}</span>
            </span>
          )}
        </div>
        <div className="flex-1 min-w-0 px-5 py-[18px]">
          {series && series.some((d) => d.value !== null) ? (
            <DayBars days={series} basisLabel={basisLabel} age={age} platformName={platformName} />
          ) : (
            <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">{tp('noDailyYet', { platform: platformName })}</p>
          )}
        </div>
      </div>

      {tiles.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-2 border-t border-rule">
          {tiles.map(({ field, labelKey }) => {
            const cell = cells[field]
            return (
              <div key={field} className="flex flex-col gap-1.5 min-w-0 px-3.5 lg:px-5 py-3 border-r border-b border-rule -mb-px lg:even:border-r-0">
                <span className="font-sans text-[12px] text-ink-soft truncate">{t(labelKey)}</span>
                <span
                  className={cn(
                    'font-ibm-plex font-light text-[22px] leading-none tabular-nums',
                    cell.value === null ? 'text-rule-strong' : 'text-ink',
                    cell.state === 'unreadable' && 'underline decoration-dotted underline-offset-4',
                  )}
                  title={
                    cell.state === 'unreadable' && cell.asOf ? t('staleValue', { date: cell.asOf.slice(0, 10) })
                    : cell.state === 'awaiting_permission' ? t('awaitingPermission', { platform: platformName })
                    : undefined
                  }
                >
                  {cell.value === null ? '—'
                    : field === 'watchTimeSeconds' ? formatDuration(cell.value)
                    : cell.value.toLocaleString(locale)}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <p className="flex items-start gap-2 px-3.5 py-2.5 bg-band border-t border-rule font-sans text-[11.5px] leading-[1.5] text-ink-soft">
        <Info className="w-3.5 h-3.5 mt-px shrink-0 text-ink-muted" />
        <span>{[tp('asReported', { platform: platformName }), missingNote].filter(Boolean).join(' ')}</span>
      </p>
    </div>
  )
}

/**
 * The first seven days, one bar each, its value above it. A day not observed
 * is a flat stub, never a zero bar; today's bar is lighter, still counting; a
 * reading covering several days is drawn lighter with a note on hover.
 */
function DayBars({ days, basisLabel, age, platformName }: { days: ReachDay[]; basisLabel: string; age: number | null; platformName: string }) {
  const t = useTranslations('posts.details')
  const tp = useTranslations('posts.details.page')
  const locale = useLocale()
  const values = days.map((d) => d.value ?? 0)
  const max = Math.max(...values, 1)
  const total = values.reduce((a, b) => a + b, 0)
  const dayOne = days[0]?.value
  const share = typeof dayOne === 'number' && total > 0 && days[0].spanDays === 1 ? Math.round((dayOne / total) * 100) : null
  const counting = age !== null && age < days.length ? age : null
  const last = days.length

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-sans text-[13px] font-medium text-ink">{tp('firstWeek', { basis: basisLabel })}</span>
        {share !== null && (
          <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">{tp('firstDayShare', { pct: share })}</span>
        )}
      </div>
      <div className="flex items-end gap-2.5 h-[118px] border-b border-rule">
        {days.map((d, i) => (
          <div key={d.ageDay} className="flex-1 h-full flex flex-col justify-end items-center gap-1">
            {d.value !== null && (
              <span className="font-mono text-[10px] text-ink-soft tabular-nums">{d.value.toLocaleString(locale)}</span>
            )}
            {d.value === null ? (
              <span title={t('noReading')} className="block w-full h-[2px] bg-rule" />
            ) : (
              <span
                title={d.spanDays > 1 ? t('spanNote', { days: d.spanDays }) : undefined}
                className={cn('block w-full', i === counting || d.spanDays > 1 ? 'bg-rule-strong' : 'bg-ink')}
                style={{ height: `${Math.max(3, Math.round((d.value / max) * 88))}px` }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-2.5">
        {days.map((d) => (
          <span key={d.ageDay} className="flex-1 text-center font-mono text-[10px] text-ink-muted">
            {t('dayShort', { n: d.ageDay + 1 })}
          </span>
        ))}
      </div>
      {counting !== null && (
        <span className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted">
          {counting + 1 < last
            ? tp('stillCountingRest', { today: counting + 1, from: counting + 2, to: last, platform: platformName })
            : tp('stillCounting', { today: counting + 1 })}
        </span>
      )}
    </div>
  )
}
