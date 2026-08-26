'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { ArrowDownRight, ArrowRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { SURFACE, panelHeaderClass } from '@/components/ui/app-surface'
import { raisedCardClass } from '@/components/ui/raised-button'
import { Eyebrow, segmentClass } from '@/components/ui/app-page'
import { getPlatformDisplayName, getPlatformLogo } from '@/lib/platform-utils'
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
 * "Am I improving?" — one chart, whatever the workspace holds.
 *
 * This was a panel per platform, which is fine at three and unusable at eight:
 * near-identical charts stacked down the page, growing with every account
 * connected, and the reader scrolling past most of them to reach the table.
 *
 * The obvious compression — one chart, one series per platform — is the one
 * thing that cannot be done here. LinkedIn counts impressions, Instagram counts
 * views and Pinterest counts reach over a rolling 30 days; drawing those on one
 * axis says they are the same measurement, which is the exact claim this whole
 * page was rebuilt to stop making. Not summed, but not co-plotted either.
 *
 * So the split is: the CHART shows one platform, and a row of chips carries
 * every platform's headline for the selected metric at once. The chips are what
 * the extra charts were really providing — "which of these is moving, and which
 * way" — at a fraction of the height, and they double as the selector. One
 * graph on the page no matter how many accounts are connected, and comparing
 * two platforms is a click rather than a scroll.
 *
 * Everything below the selector is unchanged: buckets are weeks or months and
 * never days, reach and engagement are per post rather than totals, and every
 * plotted value is a median so one viral post cannot decide the axis.
 */
export function PerformanceTrend({
  trends,
  focus,
  onSelectBucket,
}: {
  trends: PlatformTrend[]
  /** Which platform+bucket the posts table is currently narrowed to. */
  focus?: { platform: string; bucketKey: string } | null
  onSelectBucket?: (platform: string, bucket: TrendBucket | null) => void
}) {
  const t = useTranslations('analytics')
  const locale = useLocale()

  const [platform, setPlatform] = React.useState<string | null>(null)
  const [metric, setMetric] = React.useState<TrendMetric>('rate')

  // Land on a platform that can show the default metric, rather than simply the
  // busiest: opening on an account whose API reports no impressions puts the
  // reader on the thinnest view the workspace has.
  const selected =
    trends.find((tr) => tr.platform === platform) ??
    trends.find((tr) => availableMetrics(tr).includes('rate')) ??
    trends[0]
  if (!selected) return null

  // The union across platforms, so the row does not resize when the reader
  // switches. Every tab here is real for at least one platform, and the chips
  // already say which ones cannot answer it.
  const metrics = METRIC_ORDER.filter((m) => trends.some((tr) => availableMetrics(tr).includes(m)))
  const supported = availableMetrics(selected)
  const active = supported.includes(metric) ? metric : supported[0]

  // Labelled by whatever the SELECTED platform counts. When it counts nothing
  // of the kind, borrow a label from a platform that does, so the tab still
  // reads as something rather than disappearing.
  const basis =
    selected.reachBasis ?? trends.find((tr) => tr.reachBasis)?.reachBasis ?? 'impressions'
  const reachLabel = t(`metric.${basis === 'reach_30d' ? 'reach30d' : basis}`)
  const metricLabel = t(`trend.metric.${active}`, { metric: reachLabel })
  const direction = directionFor(selected, active)
  const format = formatterFor(active)
  const latest = latestValue(selected, active)

  /**
   * Selecting a platform can land on a metric it cannot report — X on a basic
   * token has no impressions and therefore no rate. Fall to something it CAN
   * plot rather than showing an empty chart, which reads as "no data in this
   * period" when the truth is "this API never gives us that number".
   */
  const choosePlatform = (next: PlatformTrend) => {
    setPlatform(next.platform)
    const allowed = availableMetrics(next)
    if (!allowed.includes(active)) setMetric(allowed[0])
  }

  const disabledTab = (m: TrendMetric) => !supported.includes(m)

  return (
    <div className={cn(raisedCardClass(), 'bg-paper')}>
      {/* No title here: the section heading directly above already carries
          "Over time" and its explanation, and repeating it inside the panel it
          introduces is furniture. */}
      <div className={cn(panelHeaderClass, 'flex-wrap justify-end')}>
        <div className="flex flex-wrap gap-1">
          {metrics.map((m) => (
            <button
              key={m}
              type="button"
              className={cn(
                segmentClass(m === active),
                // Present but not answerable by the platform on screen. Faded
                // rather than removed, so the row keeps its shape and the
                // reader can see the metric exists elsewhere.
                disabledTab(m) && 'opacity-40 cursor-help',
              )}
              title={disabledTab(m) ? t('unavailable.notExposed') : undefined}
              onClick={() => !disabledTab(m) && setMetric(m)}
            >
              {t(`trend.metric.${m}`, { metric: reachLabel })}
            </button>
          ))}
        </div>
      </div>

      {/* Every platform's answer, at a glance. This is the row that replaced
          the stack of charts — with one connected account it says nothing the
          headline below does not, so it is not drawn. */}
      {trends.length > 1 && (
        <div className="flex flex-wrap gap-1.5 px-4 py-3 border-b border-rule">
          {trends.map((tr) => (
            <PlatformChip
              key={tr.platform}
              trend={tr}
              metric={active}
              isActive={tr.platform === selected.platform}
              onSelect={() => choosePlatform(tr)}
            />
          ))}
        </div>
      )}

      <div className="flex flex-col gap-1.5 px-4 pt-4 pb-3">
        <Eyebrow>
          {trends.length > 1
            ? `${getPlatformDisplayName(selected.platform)} · ${metricLabel}`
            : metricLabel}
        </Eyebrow>

        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="font-sans text-[28px] font-semibold leading-none tabular-nums text-ink">
            {latest === null ? '—' : format(latest)}
          </span>
          <Change direction={direction} metric={active} format={format} />
        </div>
      </div>

      <BucketChart
        trend={selected}
        metric={active}
        format={format}
        locale={locale}
        selectedBucket={focus?.platform === selected.platform ? focus.bucketKey : null}
        onSelectBucket={(bucket) => onSelectBucket?.(selected.platform, bucket)}
      />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Selector                                                                    */
/* -------------------------------------------------------------------------- */

/**
 * One platform's headline, and the control that focuses the chart on it.
 *
 * A platform that cannot report the selected metric shows a dash rather than
 * being hidden: "X does not report impressions" is something the reader should
 * be able to see, and dropping the chip would make the platform look absent
 * from the period instead.
 */
function PlatformChip({
  trend,
  metric,
  isActive,
  onSelect,
}: {
  trend: PlatformTrend
  metric: TrendMetric
  isActive: boolean
  onSelect: () => void
}) {
  const t = useTranslations('analytics')
  const supported = availableMetrics(trend).includes(metric)
  const value = supported ? latestValue(trend, metric) : null
  const direction = supported ? directionFor(trend, metric) : null
  const format = formatterFor(metric)
  const logo = getPlatformLogo(trend.platform)

  const Icon =
    direction?.verdict === 'up'
      ? ArrowUpRight
      : direction?.verdict === 'down'
        ? ArrowDownRight
        : ArrowRight

  const colour =
    metric === 'posts' || !direction || direction.verdict === 'flat'
      ? SURFACE.inkSoft
      : direction.verdict === 'up'
        ? SURFACE.ok
        : SURFACE.danger

  return (
    <button
      type="button"
      onClick={onSelect}
      title={supported ? undefined : t('unavailable.notExposed')}
      aria-pressed={isActive}
      className={cn(
        'inline-flex items-center gap-2 px-2.5 py-1.5 border transition-colors',
        'focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
        isActive
          ? 'border-ink bg-band'
          : 'border-rule bg-paper hover:border-ink',
      )}
    >
      {logo && <Image src={logo} alt="" width={14} height={14} className="shrink-0" />}
      <span className={cn('font-sans text-[12px]', isActive ? 'text-ink font-medium' : 'text-ink-soft')}>
        {getPlatformDisplayName(trend.platform)}
      </span>
      <span className="font-sans text-[12px] font-semibold tabular-nums text-ink">
        {value === null ? '—' : format(value)}
      </span>
      {direction && (
        <Icon size={12} strokeWidth={2.5} style={{ color: colour }} className="shrink-0" />
      )}
    </button>
  )
}

/* -------------------------------------------------------------------------- */
/* Headline change                                                             */
/* -------------------------------------------------------------------------- */

function Change({
  direction,
  metric,
  format,
}: {
  direction: ReturnType<typeof directionFor>
  metric: TrendMetric
  format: (v: number) => string
}) {
  const t = useTranslations('analytics')

  if (!direction) {
    return <span className="font-sans text-[12px] text-ink-muted">{t('trend.notEnough')}</span>
  }

  const Icon =
    direction.verdict === 'up' ? ArrowUpRight : direction.verdict === 'down' ? ArrowDownRight : ArrowRight

  // Publishing less is a fact needed to read the other three, not a failure, so
  // the post count gets no judgement colour.
  const colour =
    metric === 'posts' || direction.verdict === 'flat'
      ? SURFACE.inkSoft
      : direction.verdict === 'up'
        ? SURFACE.ok
        : SURFACE.danger

  return (
    <span className="inline-flex items-baseline gap-1.5 font-sans text-[12px] tabular-nums">
      <Icon size={14} strokeWidth={2.25} style={{ color: colour }} className="translate-y-[2px]" />
      <span className="font-semibold" style={{ color: colour }}>
        {direction.verdict === 'flat'
          ? t('trend.verdict.flat')
          : t(`trend.verdict.${direction.verdict}`, { pct: Math.abs(direction.changePct) })}
      </span>
      <span className="text-ink-muted">{t('trend.against', { earlier: format(direction.earlier) })}</span>
    </span>
  )
}

/** Rate first: it is the question, and the other three are context for it. */
const METRIC_ORDER: TrendMetric[] = ['rate', 'reach', 'engagement', 'posts']

/** The most recent bucket that actually holds a value. */
function latestValue(trend: PlatformTrend, metric: TrendMetric): number | null {
  const populated = trend.buckets.filter((b) => b.postCount > 0)
  for (let i = populated.length - 1; i >= 0; i--) {
    const v = valueFor(populated[i], metric)
    if (v !== null) return v
  }
  return null
}

/* -------------------------------------------------------------------------- */
/* Chart                                                                       */
/* -------------------------------------------------------------------------- */

const PLOT_HEIGHT = 168

/**
 * Comfortable width per column.
 *
 * The plot is capped at `columns x this` rather than stretching to the panel.
 * Three monthly buckets across a full-width panel put each bar in the middle of
 * a 340px void, which reads as a broken chart rather than a short one. Set
 * generously, because the cap only ever binds on the SHORT ranges: past six
 * buckets the container is narrower than the cap and the columns divide the
 * full width as before, so nothing is given up on a year.
 */
const COLUMN_WIDTH = 176
/** Left gutter for the scale. Repeated under the plot so labels stay aligned. */
const GUTTER = 'w-[34px] shrink-0'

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

  const lastWithValue = values.reduce((acc, v, i) => (v !== null ? i : acc), -1)
  const stride = trend.buckets.length > 9 ? 2 : 1
  const plotMax = trend.buckets.length * COLUMN_WIDTH

  return (
    <div className="px-4 pb-4">
      <div className="flex">
        <div className={cn(GUTTER, 'relative')} style={{ height: PLOT_HEIGHT }}>
          {/* Mono, because it is a scale rather than prose — the same family as
              the eyebrow above and the axis below. */}
          {[1, 0.5, 0].map((f) => (
            <span
              key={f}
              className="absolute right-2 font-mono text-[9px] text-ink-faint tabular-nums -translate-y-1/2"
              style={{ top: `${(1 - f) * 100}%` }}
            >
              {max === 0 ? '' : format(round(max * f))}
            </span>
          ))}
        </div>

        <div className="relative flex-1 min-w-0" style={{ height: PLOT_HEIGHT, maxWidth: plotMax }}>
          {/* Ruled, like every other surface in the app. The 0 line is solid;
              the two above it are hairlines that the bars sit in front of. */}
          {[1, 0.5].map((f) => (
            <span
              key={f}
              className="absolute inset-x-0 h-px bg-rule-soft"
              style={{ top: `${(1 - f) * 100}%` }}
              aria-hidden
            />
          ))}
          <span className="absolute inset-x-0 bottom-0 h-px bg-rule" aria-hidden />

          <div className="absolute inset-0 flex items-end gap-1.5 sm:gap-2">
            {trend.buckets.map((bucket, i) => {
              const value = values[i]
              const isHovered = hovered === bucket.key
              const isSelected = selectedBucket === bucket.key
              const emphasised = isHovered || isSelected || (selectedBucket === null && i === lastWithValue)
              const dimmed = selectedBucket !== null && !isSelected
              const height = value === null || max === 0 ? 0 : Math.max((value / max) * 100, 1)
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
                    'group relative flex-1 flex flex-col justify-end h-full min-w-0',
                    'transition-opacity focus:outline-none focus-visible:ring-1 focus-visible:ring-ink',
                    bucket.postCount === 0 ? 'cursor-default' : 'cursor-pointer',
                    dimmed && 'opacity-35',
                  )}
                  aria-label={`${bucketLabel(bucket, trend.granularity, locale, 'long')}: ${
                    value === null ? '—' : format(value)
                  }`}
                >
                  {value !== null && emphasised && (
                    <span className="font-mono text-[10px] tabular-nums text-center leading-none pb-1 text-ink">
                      {format(value)}
                    </span>
                  )}

                  {value !== null && (
                    <div
                      className="w-full max-w-[96px] mx-auto"
                      style={{
                        height: `${height}%`,
                        // Flame at two opacities — the app's emphasis device.
                        // The solid cap is the data mark; the wash below is
                        // context, so a quiet bar still reads as a bar.
                        backgroundColor: emphasised ? 'rgba(255,109,31,0.42)' : 'rgba(255,109,31,0.20)',
                        borderTop: `2px solid ${emphasised ? SURFACE.flame : 'rgba(255,109,31,0.7)'}`,
                        // One post carried this bucket. Real, so drawn at full
                        // height, but hatched so it does not read as repeatable.
                        ...(dominated
                          ? {
                              backgroundImage: `repeating-linear-gradient(45deg, transparent 0 3px, ${SURFACE.paper} 3px 5px)`,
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
        </div>
      </div>

      <div className="flex pt-2">
        <span className={GUTTER} aria-hidden />
        <div className="flex-1 min-w-0 flex gap-1.5 sm:gap-2" style={{ maxWidth: plotMax }}>
          {trend.buckets.map((bucket, i) => (
            <span
              key={bucket.key}
              className="flex-1 min-w-0 text-center font-mono text-[9px] uppercase tracking-[0.12em] text-ink-faint truncate"
            >
              {i % stride === 0
                ? bucketLabel(bucket, trend.granularity, locale, 'short', showsYear(trend.buckets, i))
                : ' '}
            </span>
          ))}
        </div>
      </div>

      {selectedBucket && (
        <button
          type="button"
          onClick={() => onSelectBucket?.(null)}
          className="mt-3 font-mono text-[10px] uppercase tracking-[0.12em] text-flame hover:underline"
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
  /** Edge columns anchor inward, or the card spills out of the panel. */
  align: 'start' | 'center' | 'end'
}) {
  const t = useTranslations('analytics')
  const value = valueFor(bucket, metric)

  return (
    <div
      role="tooltip"
      className={cn(
        // Pinned to the TOP of the column rather than above it: measured from a
        // full-height button, `bottom-full` lifted the card clear out of the
        // chart on a short bar and sat it over the metric tabs.
        'absolute top-0 z-10 w-max max-w-[220px]',
        'bg-ink text-paper border-[1.5px] border-ink px-2.5 py-2 text-left pointer-events-none',
        'flex flex-col gap-1',
        align === 'start' && 'left-0',
        align === 'center' && 'left-1/2 -translate-x-1/2',
        align === 'end' && 'right-0',
      )}
    >
      <span className="font-mono text-[9px] uppercase tracking-[0.12em] opacity-70">
        {bucketLabel(bucket, trend.granularity, locale, 'long')}
      </span>
      <span className="font-sans text-[15px] font-semibold tabular-nums leading-none">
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

function round(n: number): number {
  return n >= 10 ? Math.round(n) : Math.round(n * 10) / 10
}

/**
 * The year is printed on the first bucket and wherever it rolls over, and
 * nowhere else.
 *
 * `MMM yy` on every tick produced "May 26", which reads as the 26th of May
 * rather than May 2026 — the one thing an axis label must not be ambiguous
 * about. A bare month is unambiguous, and the tooltip carries the full date.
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
