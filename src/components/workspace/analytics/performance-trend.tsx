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
 * "Am I improving?" — answered in the page's own visual language.
 *
 * The arithmetic here is unchanged and deliberate: buckets are weeks or months
 * and never days, reach and engagement are per post rather than totals, and
 * every plotted value is a median so one viral post cannot decide the shape of
 * the axis. What changed is the drawing.
 *
 * The first cut was a flat panel of rounded peach blocks, which belongs to no
 * part of this app. Three things bring it back into the family:
 *
 *   The panel is `raisedCardClass` — ink border, hard offset shadow — so it
 *   sits in the same family as the metric cards above it instead of reading as
 *   a lighter, separate widget.
 *
 *   Colour is flame at two opacities, which is how emphasis is carried
 *   everywhere else (`marketing/page-sections.tsx` steps its dots the same way).
 *   `#F7B380` was a fill invented for this chart and used nowhere else.
 *
 *   The plot is RULED. Hairline gridlines, a solid baseline, mono axis labels.
 *   That is the app's grammar, and it also removes the reason the first version
 *   printed a number over every bar: with no axis the labels were the only way
 *   to read a value, and twelve of them was clutter. The scale carries it now,
 *   the latest bar keeps its figure, and hovering gives the rest.
 *
 * The headline mirrors `MetricTile` exactly — eyebrow, then a large ink value,
 * then a small coloured change. The previous version put the change itself in
 * 15px colour, which is louder than anything on the cards it sits beneath.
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

  const metrics = availableMetrics(trend)
  const active = metrics.includes(metric) ? metric : metrics[0]

  const logo = getPlatformLogo(trend.platform)
  const reachLabel = t(
    `metric.${trend.reachBasis === 'reach_30d' ? 'reach30d' : trend.reachBasis ?? 'impressions'}`,
  )
  const metricLabel = t(`trend.metric.${active}`, { metric: reachLabel })
  const direction = directionFor(trend, active)
  const format = formatterFor(active)

  const populated = trend.buckets.filter((b) => b.postCount > 0)
  const latest = populated.length ? valueFor(populated[populated.length - 1], active) : null

  return (
    <div className={cn(raisedCardClass(), 'bg-paper')}>
      <div className={cn(panelHeaderClass, 'flex-wrap')}>
        <h3 className="flex items-center gap-2.5 font-sans text-[13px] font-semibold text-ink truncate">
          {logo && (
            <Image
              src={logo}
              alt=""
              width={16}
              height={16}
            className="shrink-0"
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

      <Headline
        label={metricLabel}
        latest={latest}
        metric={active}
        direction={direction}
        format={format}
      />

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
/* Headline                                                                    */
/* -------------------------------------------------------------------------- */

function Headline({
  label,
  latest,
  metric,
  direction,
  format,
}: {
  label: string
  latest: number | null
  metric: TrendMetric
  direction: ReturnType<typeof directionFor>
  format: (v: number) => string
}) {
  const t = useTranslations('analytics')

  const Icon =
    direction?.verdict === 'up'
      ? ArrowUpRight
      : direction?.verdict === 'down'
        ? ArrowDownRight
        : ArrowRight

  // Publishing less is a fact needed to read the other three, not a failure, so
  // the post count gets no judgement colour.
  const judged = metric !== 'posts'
  const colour =
    !judged || !direction || direction.verdict === 'flat'
      ? SURFACE.inkSoft
      : direction.verdict === 'up'
        ? SURFACE.ok
        : SURFACE.danger

  return (
    <div className="flex flex-col gap-1.5 px-4 pt-4 pb-3">
      <Eyebrow>{label}</Eyebrow>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-sans text-[28px] font-semibold leading-none tabular-nums text-ink">
          {latest === null ? '—' : format(latest)}
        </span>

        {direction ? (
          <span className="inline-flex items-baseline gap-1.5 font-sans text-[12px] tabular-nums">
            <Icon size={14} strokeWidth={2.25} style={{ color: colour }} className="translate-y-[2px]" />
            <span className="font-semibold" style={{ color: colour }}>
              {direction.verdict === 'flat'
                ? t('trend.verdict.flat')
                : t(`trend.verdict.${direction.verdict}`, { pct: Math.abs(direction.changePct) })}
            </span>
            <span className="text-ink-muted">
              {t('trend.against', { earlier: format(direction.earlier) })}
            </span>
          </span>
        ) : (
          <span className="font-sans text-[12px] text-ink-muted">{t('trend.notEnough')}</span>
        )}
      </div>
    </div>
  )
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
