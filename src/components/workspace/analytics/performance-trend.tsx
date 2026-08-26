'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { SURFACE, FLAME_RAMP, panelClass, panelHeaderClass } from '@/components/ui/app-surface'
import { getPlatformDisplayName, getPlatformLogo, platformLogoNeedsInvert } from '@/lib/platform-utils'
import { formatMetricNumber } from '@/components/posts/shared/table-utils'
import type { PlatformTrend, TrendBucket } from '@/lib/metrics/trend'

/**
 * "Am I improving?" — the one question a single window cannot answer.
 *
 * Two views of the same rows, deliberately not one:
 *
 *   Monthly bars give the direction. A month is the smallest bucket that holds
 *   enough posts to mean something; the chart this replaces used days, and a
 *   7-day rolling average over single-digit daily deltas is where the notorious
 *   `0.6` on the y-axis came from.
 *
 *   A per-post scatter gives the spread the bars hide. Every dot is one real
 *   measurement at its real publish date — nothing interpolated, nothing
 *   averaged — so a month carried by one viral post shows up as one big low dot
 *   rather than as a good month. That case is not hypothetical: a single
 *   high-reach post can pull its month's aggregate rate far below the
 *   typical post while every other post that month was ordinary.
 *
 * There is no fitted trend line. A regression over forty-odd noisy points is a
 * derived number presented with more confidence than the data carries, which is
 * the habit this whole page was rebuilt to break. The bars carry the direction;
 * the dotted median gives the eye something to compare against.
 */
export function PerformanceTrend({ trend }: { trend: PlatformTrend }) {
  const t = useTranslations('analytics')
  // Never `undefined` — `toLocaleDateString(undefined, …)` resolves to the
  // runtime's own locale, which is the server's on the first paint and the
  // browser's on hydration ("Aug 24" against "24 Aug"). Threading the app's
  // locale through makes both passes agree.
  const locale = useLocale()
  const logo = getPlatformLogo(trend.platform)

  const reachLabel = t(
    `metric.${trend.reachBasis === 'reach_30d' ? 'reach30d' : trend.reachBasis ?? 'impressions'}`,
  )

  return (
    <div className={panelClass()}>
      <div className={panelHeaderClass}>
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
        <span className="font-sans text-[11px] text-ink-muted shrink-0">{t('trend.byMonth')}</span>
      </div>

      {/* Small multiples on a shared month axis. Volume first, because a change
          in the other two is only meaningful once you know whether it came with
          a change in how much was published. */}
      <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-rule">
        <BucketBars
          label={t('trend.posts')}
          locale={locale}
          buckets={trend.buckets}
          pick={(b) => b.postCount}
          format={(v) => String(v)}
        />
        <BucketBars
          label={t('trend.medianReach', { metric: reachLabel })}
          locale={locale}
          buckets={trend.buckets}
          pick={(b) => b.medianReach}
          format={formatMetricNumber}
          /* The only series where "one post carried this month" changes how the
             bar should be read. Hatching the post count would say nothing. */
          markDominated
        />
        {trend.hasRate && (
          <BucketBars
            label={t('trend.medianRate')}
            locale={locale}
            buckets={trend.buckets}
            pick={(b) => b.medianRate}
            format={(v) => `${v}%`}
          />
        )}
      </div>

      {trend.hasRate && trend.points.length >= 4 && (
        <RateScatter trend={trend} locale={locale} label={t('trend.perPostRate')} />
      )}
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Monthly bars                                                                */
/* -------------------------------------------------------------------------- */

/**
 * One metric across the window's months.
 *
 * Months with no posts keep their slot as a baseline tick. Dropping them would
 * compress a three-month silence into its neighbours and make an interrupted
 * run read as continuous.
 */
function BucketBars({
  label,
  locale,
  buckets,
  pick,
  format,
  markDominated,
}: {
  label: string
  locale: string
  buckets: TrendBucket[]
  pick: (b: TrendBucket) => number | null
  format: (v: number) => string
  /** Hatch buckets where one post supplied most of the reach. */
  markDominated?: boolean
}) {
  const t = useTranslations('analytics')
  const values = buckets.map(pick)
  const max = Math.max(...values.map((v) => v ?? 0), 0)

  const populated = values.map((v, i) => (v !== null ? i : -1)).filter((i) => i >= 0)
  const latestIndex = populated.length ? populated[populated.length - 1] : -1
  const latest = latestIndex >= 0 ? values[latestIndex] : null

  return (
    <div className="flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-sans text-[11px] font-medium text-ink-muted">{label}</span>
        <span className="font-sans text-[15px] font-semibold text-ink tabular-nums leading-none">
          {latest === null ? '—' : format(latest)}
        </span>
      </div>

      <div className="flex items-end gap-[3px] h-[52px]" role="img" aria-label={label}>
        {buckets.map((bucket, i) => {
          const value = values[i]
          const height = value === null || max === 0 ? 0 : Math.max((value / max) * 100, 2)
          // One post carrying the month. The bar is still drawn at full height
          // because the number is real, but it is hatched so it does not read as
          // a repeatable result.
          const dominated = markDominated === true && (bucket.topPostShare ?? 0) > 0.5

          return (
            <div
              key={bucket.key}
              className="flex-1 flex flex-col justify-end h-full min-w-0"
              title={tooltip(bucket, value, format, t, locale)}
            >
              {value === null ? (
                <div className="h-px w-full bg-rule" />
              ) : (
                <div
                  className="w-full transition-[height]"
                  style={{
                    height: `${height}%`,
                    background: i === latestIndex ? SURFACE.flame : FLAME_RAMP[2],
                    // Hatch = the month is one post, not a pattern.
                    ...(dominated
                      ? {
                          backgroundImage: `repeating-linear-gradient(45deg, ${SURFACE.paper}00 0 3px, ${SURFACE.paper}CC 3px 5px)`,
                        }
                      : {}),
                  }}
                />
              )}
            </div>
          )
        })}
      </div>

      <div className="flex justify-between font-sans text-[10px] text-ink-faint tabular-nums">
        <span>{monthLabel(buckets[0], locale)}</span>
        <span>{monthLabel(buckets[buckets.length - 1], locale)}</span>
      </div>
    </div>
  )
}

function tooltip(
  bucket: TrendBucket,
  value: number | null,
  format: (v: number) => string,
  t: ReturnType<typeof useTranslations>,
  locale: string,
): string {
  const head = `${monthLabel(bucket, locale, 'long')} — ${value === null ? '—' : format(value)}`
  if (bucket.postCount === 0) return `${head}\n${t('trend.noPosts')}`
  const parts = [head, t('metric.postsCount', { count: bucket.postCount })]
  if ((bucket.topPostShare ?? 0) > 0.5) {
    parts.push(t('trend.dominatedBySingle', { pct: Math.round((bucket.topPostShare ?? 0) * 100) }))
  }
  return parts.join('\n')
}

function monthLabel(bucket: TrendBucket, locale: string, month: 'short' | 'long' = 'short'): string {
  return new Date(bucket.start).toLocaleDateString(locale, {
    month,
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/* -------------------------------------------------------------------------- */
/* Per-post scatter                                                            */
/* -------------------------------------------------------------------------- */

const H = 190
const PAD = { top: 14, right: 12, bottom: 22, left: 34 }

/**
 * The container's pixel width, so the SVG can be drawn 1:1.
 *
 * A fixed `viewBox` scaled to `width: 100%` scales its CONTENTS too: at 1450px
 * a 720-unit box doubles every font size and every dot radius, which is how the
 * first cut of this ended up with 20px axis labels and circles the size of a
 * thumbnail. Measuring instead keeps one user unit equal to one CSS pixel at
 * every container width.
 */
function useElementWidth<T extends HTMLElement>() {
  const ref = React.useRef<T | null>(null)
  const [width, setWidth] = React.useState(0)

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    // The observer fires once on observe with the current size, so there is no
    // synchronous setState here and no cascading render on mount.
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (next) setWidth(Math.round(next))
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return [ref, width] as const
}

function RateScatter({
  trend,
  locale,
  label,
}: {
  trend: PlatformTrend
  locale: string
  label: string
}) {
  const t = useTranslations('analytics')
  const [ref, W] = useElementWidth<HTMLDivElement>()
  const points = trend.points

  const xs = points.map((p) => p.at)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const spanX = Math.max(maxX - minX, 1)

  const maxY = Math.max(...points.map((p) => p.rate ?? 0), 0.1)
  const maxR = Math.max(...points.map((p) => p.reach ?? 0), 1)

  const x = (at: number) => PAD.left + ((at - minX) / spanX) * (W - PAD.left - PAD.right)
  const y = (rate: number) => PAD.top + (1 - rate / maxY) * (H - PAD.top - PAD.bottom)

  const rates = points.map((p) => p.rate as number).sort((a, b) => a - b)
  const mid = Math.floor(rates.length / 2)
  const medianRate = rates.length % 2 === 0 ? (rates[mid - 1] + rates[mid]) / 2 : rates[mid]

  return (
    <div className="flex flex-col gap-1.5 px-4 py-3.5 border-t border-rule">
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-sans text-[11px] font-medium text-ink-muted">{label}</span>
        <span className="font-sans text-[10px] text-ink-faint">{t('trend.dotSize')}</span>
      </div>

      <div ref={ref} className="w-full">
        {W > 0 && (
          <svg width={W} height={H} role="img" aria-label={label}>
            {/* Month boundaries, so the dots and the bars above share one axis. */}
            {trend.buckets.map((b) => {
              const at = Date.parse(b.start)
              if (at < minX || at > maxX) return null
              return (
                <line
                  key={b.key}
                  x1={x(at)}
                  x2={x(at)}
                  y1={PAD.top}
                  y2={H - PAD.bottom}
                  stroke={SURFACE.ruleSoft}
                  strokeWidth={1}
                />
              )
            })}

            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={H - PAD.bottom}
              y2={H - PAD.bottom}
              stroke={SURFACE.rule}
              strokeWidth={1}
            />

            {/* The typical post. An anchor to read the cloud against, and the one
                summary statistic here that a single outlier cannot move. */}
            <line
              x1={PAD.left}
              x2={W - PAD.right}
              y1={y(medianRate)}
              y2={y(medianRate)}
              stroke={SURFACE.inkFaint}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
            <text
              x={W - PAD.right}
              y={y(medianRate) - 5}
              textAnchor="end"
              fontSize={10}
              fill={SURFACE.inkMuted}
              /* Halo, so the label stays legible where the cloud reaches the
                 right-hand edge. */
              stroke={SURFACE.paper}
              strokeWidth={3}
              paintOrder="stroke"
            >
              {t('trend.median', { value: Math.round(medianRate * 10) / 10 })}
            </text>

            <text x={2} y={PAD.top + 4} fontSize={10} fill={SURFACE.inkFaint}>
              {Math.round(maxY * 10) / 10}%
            </text>
            <text x={2} y={H - PAD.bottom} fontSize={10} fill={SURFACE.inkFaint}>
              0%
            </text>

            {points.map((p) => {
              // sqrt, so AREA is proportional to reach. Reach spans three orders
              // of magnitude here and any linear radius flattens everything else.
              const r = p.reach === null ? 2 : 2.5 + Math.sqrt(p.reach / maxR) * 6
              return (
                <circle
                  key={p.postId}
                  cx={x(p.at)}
                  cy={y(p.rate as number)}
                  r={r}
                  fill={p.reach === null ? 'none' : SURFACE.flame}
                  fillOpacity={0.35}
                  stroke={SURFACE.flame}
                  strokeWidth={1}
                >
                  <title>
                    {`${new Date(p.at).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' })}\n${p.rate}%${
                      p.reach === null ? '' : ` \u00b7 ${formatMetricNumber(p.reach)}`
                    }`}
                  </title>
                </circle>
              )
            })}

            <text x={PAD.left} y={H - 6} fontSize={10} fill={SURFACE.inkFaint}>
              {new Date(minX).toLocaleDateString(locale, { month: 'short', year: 'numeric' })}
            </text>
            <text x={W - PAD.right} y={H - 6} textAnchor="end" fontSize={10} fill={SURFACE.inkFaint}>
              {new Date(maxX).toLocaleDateString(locale, { month: 'short', year: 'numeric' })}
            </text>
          </svg>
        )}
      </div>
    </div>
  )
}
