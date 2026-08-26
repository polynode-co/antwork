'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SURFACE, panelClass, panelHeaderClass } from '@/components/ui/app-surface'
import { segmentClass } from '@/components/ui/app-page'
import { getPlatformDisplayName, getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'
import {
  availableMetrics,
  directionFor,
  valueFor,
  type PlatformTrend,
  type TrendBucket,
  type TrendMetric,
} from '@/lib/metrics/trend'

/**
 * "Am I improving?" — answered in a sentence first, then shown.
 *
 * The first cut of this put three small bar charts and a per-post scatter side
 * by side and expected the reader to assemble the answer. They are all honest
 * and none of them is legible at a glance, which for the one question the page
 * exists to answer makes them the wrong shape. A scatter in particular asks the
 * reader to infer a trend from a cloud; that is a chart for someone already
 * looking for something.
 *
 * So: one metric at a time, chosen by tab. A plain sentence stating the change
 * and its direction. Big bars with their values written on them, so the chart
 * is readable without hovering anything. Hover for the detail, click to pull
 * the posts table below down to that bucket.
 *
 * What has not changed is the arithmetic. Buckets are weeks or months, never
 * days; reach and engagement are per post, not totals; and every plotted value
 * is a median, because one viral post otherwise decides the shape of the whole
 * axis.
 */
export function PerformanceTrend({
  trend,
  selectedBucket,
  onSelectBucket,
}: {
  trend: PlatformTrend
  /** Bucket key the posts table is currently filtered to, if any. */
  selectedBucket?: string | null
  onSelectBucket?: (bucket: TrendBucket | null) => void
}) {
  const t = useTranslations('analytics')
  const locale = useLocale()
  const [metric, setMetric] = React.useState<TrendMetric>('rate')

  // Only metrics this platform can actually plot. X on a basic token has no
  // impressions, so it has no rate either, and defaulting to the rate tab gave
  // it an empty chart under the words "not enough posts" — which is not what is
  // wrong. Pinterest is excluded from rate for a different reason: its
  // denominator is a shrinking 30-day window, so the rate climbs on its own.
  const metrics = availableMetrics(trend)
  const active = metrics.includes(metric) ? metric : metrics[0]

  const logo = getPlatformLogo(trend.platform)
  const reachLabel = t(
    `metric.${trend.reachBasis === 'reach_30d' ? 'reach30d' : trend.reachBasis ?? 'impressions'}`,
  )
  const direction = directionFor(trend, active)
  const format = formatterFor(active)

  return (
    <div className={panelClass()}>
      <div className={cn(panelHeaderClass, 'flex-wrap')}>
        <h3 className="flex items-center gap-2.5 font-sans text-[13px] font-semibold text-ink truncate">
          {logo && (
            <Image
              src={logo}
              alt=""
              width={16}
              height={16}
              className={cn('shrink-0', platformLogoNeedsInvert(trend.platform) && 'invert')}
            />
          )}
          {getPlatformDisplayName(trend.platform)}
        </h3>
        <div className="flex flex-wrap gap-1">
          {metrics.map((m) => (
            <button
              key={m}
              type="button"
              className={segmentClass(m === active)}
              onClick={() => setMetric(m)}
            >
              {t(`trend.metric.${m}`, { metric: reachLabel })}
            </button>
          ))}
        </div>
      </div>

      {/* The answer, in words, before any chart. */}
      <Verdict metric={active} direction={direction} format={format} />

      <BucketChart
        trend={trend}
        metric={active}
        format={format}
        locale={locale}
        selectedBucket={selectedBucket ?? null}
        onSelectBucket={onSelectBucket}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* The sentence                                                                */
/* -------------------------------------------------------------------------- */

function Verdict({
  metric,
  direction,
  format,
}: {
  metric: TrendMetric
  direction: ReturnType<typeof directionFor>
  format: (v: number) => string
}) {
  const t = useTranslations('analytics')

  if (!direction) {
    return (
      <p className="px-4 py-3 border-b border-rule font-sans text-[13px] text-ink-muted">
        {t('trend.notEnough')}
      </p>
    )
  }

  const Icon =
    direction.verdict === 'up' ? ArrowUpRight : direction.verdict === 'down' ? ArrowDownRight : ArrowRight

  // Green for up and red for down would be wrong on the posts tab: publishing
  // less is not a failure, it is a fact the reader needs in order to read the
  // other three. Only the performance metrics get a judgement colour.
  const judged = metric !== 'posts'
  const colour = !judged
    ? SURFACE.inkSoft
    : direction.verdict === 'up'
      ? SURFACE.ok
      : direction.verdict === 'down'
        ? SURFACE.danger
        : SURFACE.inkSoft

  return (
    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-4 py-3 border-b border-rule">
      <Icon size={16} strokeWidth={2.25} style={{ color: colour }} className="translate-y-[3px]" />
      <span className="font-sans text-[15px] font-semibold" style={{ color: colour }}>
        {t(`trend.verdict.${direction.verdict}`, {
          pct: Math.abs(direction.changePct),
        })}
      </span>
      <span className="font-sans text-[13px] text-ink-muted tabular-nums">
        {t('trend.comparison', {
          latest: format(direction.latest),
          earlier: format(direction.earlier),
        })}
      </span>
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* The chart                                                                   */
/* -------------------------------------------------------------------------- */

function BucketChart({
  trend,
  metric,
  format,
  locale,
  selectedBucket,
  onSelectBucket,
}: {
  trend: PlatformTrend
  metric: TrendMetric
  format: (v: number) => string
  locale: string
  selectedBucket: string | null
  onSelectBucket?: (bucket: TrendBucket | null) => void
}) {
  const t = useTranslations('analytics')
  const [hovered, setHovered] = React.useState<string | null>(null)

  const values = trend.buckets.map((b) => valueFor(b, metric))
  const max = Math.max(...values.map((v) => v ?? 0), 0)

  // Labels crowd out below roughly this width per bucket, so past it only every
  // other one is drawn. The tooltip still names every bucket.
  const stride = trend.buckets.length > 9 ? 2 : 1

  return (
    <div className="px-4 pt-5 pb-3">
      <div className="flex items-end gap-1.5 sm:gap-2 h-[190px]">
        {trend.buckets.map((bucket, i) => {
          const value = values[i]
          const isHovered = hovered === bucket.key
          const isSelected = selectedBucket === bucket.key
          const dimmed = selectedBucket !== null && !isSelected
          const height = value === null || max === 0 ? 0 : Math.max((value / max) * 100, 1.5)
          const dominated = metric === 'reach' && (bucket.topPostShare ?? 0) > 0.5

          return (
            <button
              key={bucket.key}
              type="button"
              disabled={bucket.postCount === 0}
              onMouseEnter={() => setHovered(bucket.key)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(bucket.key)}
              onBlur={() => setHovered(null)}
              onClick={() => onSelectBucket?.(isSelected ? null : bucket)}
              className={cn(
                'group relative flex-1 flex flex-col justify-end h-full min-w-0 rounded-[2px]',
                'transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-flame',
                bucket.postCount === 0 ? 'cursor-default' : 'cursor-pointer',
                dimmed && 'opacity-40',
              )}
              aria-label={`${bucketLabel(bucket, trend.granularity, locale, 'long')}: ${
                value === null ? '—' : format(value)
              }`}
            >
              {/* The value, written on the chart. The whole point of the rebuild:
                  a bar you have to hover to read is not readable. */}
              {value !== null && (
                <span
                  className={cn(
                    'font-sans text-[11px] tabular-nums text-center leading-none pb-1 transition-colors',
                    isHovered || isSelected ? 'text-ink font-semibold' : 'text-ink-muted',
                  )}
                >
                  {format(value)}
                </span>
              )}

              {value === null ? (
                <div className="h-px w-full max-w-[88px] mx-auto bg-rule" />
              ) : (
                <div
                  className="w-full max-w-[88px] mx-auto rounded-t-[2px] transition-colors"
                  style={{
                    height: `${height}%`,
                    background: isHovered || isSelected ? SURFACE.flame : '#F7B380',
                    // One post carried this bucket. The bar is real, so it is
                    // drawn at full height, but hatched so it does not read as a
                    // repeatable result.
                    ...(dominated
                      ? {
                          backgroundImage: `repeating-linear-gradient(45deg, ${SURFACE.paper}00 0 3px, ${SURFACE.paper}CC 3px 5px)`,
                        }
                      : {}),
                  }}
                />
              )}

              {isHovered && bucket.postCount > 0 && (
                <Tooltip
                  bucket={bucket}
                  trend={trend}
                  metric={metric}
                  locale={locale}
                  format={format}
                  align={i === 0 ? 'start' : i === trend.buckets.length - 1 ? 'end' : 'center'}
                />
              )}
            </button>
          )
        })}
      </div>

      <div className="flex items-start gap-1.5 sm:gap-2 pt-2 border-t border-rule mt-1">
        {trend.buckets.map((bucket, i) => (
          <span
            key={bucket.key}
            className="flex-1 min-w-0 text-center font-sans text-[10px] text-ink-faint truncate"
          >
            {i % stride === 0
              ? bucketLabel(bucket, trend.granularity, locale, 'short', showsYear(trend.buckets, i))
              : ' '}
          </span>
        ))}
      </div>

      {selectedBucket && (
        <button
          type="button"
          onClick={() => onSelectBucket?.(null)}
          className="mt-2 font-sans text-[11px] text-flame hover:underline"
        >
          {t('trend.clearFilter')}
        </button>
      )}
    </div>
  )
}

function Tooltip({
  bucket,
  trend,
  metric,
  locale,
  format,
  align,
}: {
  bucket: TrendBucket
  trend: PlatformTrend
  metric: TrendMetric
  locale: string
  format: (v: number) => string
  /** Edge columns anchor inward, or a 220px card spills out of the panel. */
  align: 'start' | 'center' | 'end'
}) {
  const t = useTranslations('analytics')
  const value = valueFor(bucket, metric)

  return (
    <div
      role="tooltip"
      className={cn(
        // Pinned to the TOP of the column rather than above it. `bottom-full`
        // measured from a full-height button, so on a short bar the card lifted
        // clear out of the chart and sat over the metric tabs.
        'absolute top-0 z-10 w-max max-w-[220px]',
        'bg-ink text-paper rounded-[3px] px-2.5 py-2 text-left pointer-events-none',
        'flex flex-col gap-1 shadow-lg',
        align === 'start' && 'left-0',
        align === 'center' && 'left-1/2 -translate-x-1/2',
        align === 'end' && 'right-0',
      )}
    >
      <span className="font-sans text-[11px] font-semibold">
        {bucketLabel(bucket, trend.granularity, locale, 'long')}
      </span>
      <span className="font-sans text-[13px] font-semibold tabular-nums">
        {value === null ? '—' : format(value)}
      </span>
      <span className="font-sans text-[10px] opacity-70 tabular-nums">
        {t('metric.postsCount', { count: bucket.postCount })}
        {bucket.reach !== null && ` · ${t('trend.totalReach', { value: formatMetricNumber(bucket.reach) })}`}
      </span>
      {(bucket.topPostShare ?? 0) > 0.5 && (
        <span className="font-sans text-[10px] opacity-70">
          {t('trend.dominatedBySingle', { pct: Math.round((bucket.topPostShare ?? 0) * 100) })}
        </span>
      )}
      {/* Every plotted number is a median, and saying so once per tooltip is
          cheaper than a legend nobody reads. */}
      {metric !== 'posts' && (
        <span className="font-sans text-[10px] opacity-70">{t('trend.medianNote')}</span>
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */

function formatterFor(metric: TrendMetric): (v: number) => string {
  if (metric === 'rate') return (v) => `${v}%`
  if (metric === 'posts') return (v) => String(v)
  return formatMetricNumber
}

/**
 * The year is printed on the first bucket and wherever it rolls over, and
 * nowhere else.
 *
 * `MMM yy` on every tick produced "May 26", which reads as the 26th of May
 * rather than May 2026 — the one thing an axis label must not be ambiguous
 * about. A bare month name is unambiguous, and the tooltip carries the full
 * date for anyone who wants it.
 */
function showsYear(buckets: TrendBucket[], index: number): boolean {
  if (index === 0) return true
  const year = (b: TrendBucket) => new Date(b.start).getUTCFullYear()
  return year(buckets[index]) !== year(buckets[index - 1])
}

function bucketLabel(
  bucket: TrendBucket,
  granularity: 'week' | 'month',
  locale: string,
  length: 'short' | 'long' = 'short',
  withYear = false,
): string {
  const d = new Date(bucket.start)
  if (granularity === 'month') {
    return d.toLocaleDateString(locale, {
      month: length === 'long' ? 'long' : 'short',
      ...(length === 'long' || withYear ? { year: 'numeric' } : {}),
      timeZone: 'UTC',
    })
  }
  return d.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(length === 'long' || withYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  })
}
