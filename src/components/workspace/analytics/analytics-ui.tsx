'use client'

import * as React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { panelClass } from '@/components/ui/app-surface'
import { getPlatformLogo } from '@/lib/platform-utils'
import { formatDuration } from '@/lib/metrics/format-duration'
import type { KeyMetric } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { reachBasisFor } from '@/lib/metrics/capabilities'
import type { Bucket } from '@/lib/metrics/analytics-buckets'

/**
 * The pieces every analytics panel shares: the ruled panel with its bracketed
 * mono head, the bars, the change badge and the number formats. One place, so
 * a dash means the same thing in every panel.
 */

export const DASH = '—'

/** The ghost colour for "the previous window" and for every bar but the newest. */
export const QUIET_BAR = 'bg-[#E9E3D8]'

/**
 * Text styles for the names on the page, so a metric or a column reads before
 * its number does. They replace 9.5px mono capitals, which were the smallest
 * text on the page and made every section look the same (2026-10-23).
 */
export const METRIC_LABEL = 'font-sans text-[12.5px] font-semibold leading-tight text-ink-soft'
export const COLUMN_HEAD = 'font-sans text-[12px] font-semibold text-ink-soft'

/**
 * A ruled panel headed by what it is: a bold title, then one plain sentence on
 * what it answers or how to read it. The old head was a bracketed 11px mono
 * label with a fragment on the right, identical on every panel, so no section
 * could be told apart at a glance.
 */
export function AnalyticsPanel({
  title,
  note,
  actions,
  className,
  bodyClassName,
  children,
}: {
  title: string
  note?: React.ReactNode
  actions?: React.ReactNode
  className?: string
  bodyClassName?: string
  children: React.ReactNode
}) {
  return (
    <section className={panelClass(cn('flex min-w-0 flex-col', className))}>
      <header className="flex items-start justify-between gap-4 border-b border-rule bg-band px-5 py-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="font-sans text-[16px] font-semibold leading-tight tracking-[-0.01em] text-ink">{title}</h2>
          {note && <p className="font-sans text-[13px] leading-[1.45] text-ink-soft">{note}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2 pt-0.5">{actions}</div>}
      </header>
      <div className={cn('flex min-w-0 flex-1 flex-col', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Compact counts, "18.4K", in the reader's locale. */
export function useCompact() {
  const locale = useLocale()
  return React.useMemo(() => {
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    const plain = new Intl.NumberFormat(locale)
    return (value: number | null | undefined, metric?: KeyMetric | 'followers'): string => {
      if (value === null || value === undefined) return DASH
      if (metric === 'watchTimeSeconds') return formatDuration(value)
      return Math.abs(value) >= 10000 ? compact.format(value) : plain.format(Math.round(value * 10) / 10)
    }
  }, [locale])
}

/** "+31%" / "−6%", or nothing without a baseline. */
export function formatChange(change: number | null): string | null {
  if (change === null || !Number.isFinite(change)) return null
  const pct = Math.round(change * 100)
  if (pct === 0) return '0%'
  return `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`
}

/** "+48" / "−3" for absolute moves (followers). */
export function formatSigned(value: number | null, fmt: (v: number) => string): string | null {
  if (value === null) return null
  if (value === 0) return '+0'
  return `${value > 0 ? '+' : '−'}${fmt(Math.abs(value))}`
}

/**
 * A change as a tinted pill with its direction drawn: ▲ green, ▼ red, flat
 * muted. Colour alone was the only signal before, in 11px mono.
 */
export function ChangeText({
  text,
  direction,
  className,
}: {
  text: string | null
  direction: number | null
  className?: string
}) {
  if (!text) return null
  const flat = direction === null || direction === 0
  const up = !flat && (direction as number) > 0
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-[3px] px-1.5 py-0.5 font-sans text-[11.5px] font-semibold tabular-nums',
        flat ? 'bg-band text-ink-muted' : up ? 'bg-[#E8F3EC] text-ok' : 'bg-[#FBEDEA] text-danger',
        className,
      )}
    >
      {!flat && <span aria-hidden className="text-[8px]">{up ? '▲' : '▼'}</span>}
      {text}
    </span>
  )
}

/** A label for a field, with the reach family named by what it counts. */
export function useMetricLabel() {
  const t = useTranslations('analytics.v2')
  return React.useCallback(
    (metric: KeyMetric | 'followers', basis?: ReachBasis, lower = false): string => {
      const ns = lower ? 'metricLower' : 'metric'
      if ((metric === 'impressions' || metric === 'reach') && basis) return t(`${ns}.${basisKey(basis)}`)
      return t(`${ns}.${metric}`)
    },
    [t],
  )
}

/**
 * The basis a key metric is labelled with on a platform: TikTok's
 * `impressions` are views, and say so.
 */
export function keyMetricBasis(platform: string, metric: KeyMetric): ReachBasis | undefined {
  if (metric === 'reach') return 'reach'
  return metric === 'impressions' ? reachBasisFor(platform) : undefined
}

function basisKey(basis: ReachBasis): 'impressions' | 'views' | 'reach' | 'reach30d' {
  return basis === 'reach_30d' ? 'reach30d' : basis
}

/**
 * Sparkbars: one bar per bucket, the newest in flame. A null bucket is a stub
 * at the axis with a dashed outline, so "not measured" never looks like zero.
 */
export function SparkBars({
  values,
  tips,
  height = 34,
  gap = 3,
  className,
}: {
  values: (number | null)[]
  /** One line per bar ("Oct 3 – Oct 9: 120"), shown while it is hovered. */
  tips?: string[]
  height?: number
  gap?: number
  className?: string
}) {
  const [active, setActive] = React.useState<number | null>(null)
  const peak = Math.max(0, ...values.map((v) => v ?? 0))
  return (
    <div className={cn('relative w-full', className)} style={{ height }} onMouseLeave={() => setActive(null)}>
      <div className="flex h-full w-full items-end" style={{ gap }} aria-hidden>
        {values.map((v, i) => {
          const last = i === values.length - 1
          const h = v === null ? 2 : peak > 0 ? Math.max((Math.max(v, 0) / peak) * height, 2) : 2
          return (
            // The column is the hover target, so a 2px bar is as easy to point at as a tall one.
            <span key={i} className="flex h-full flex-1 items-end" onMouseEnter={tips ? () => setActive(i) : undefined}>
              <span
                className={cn(
                  'w-full transition-opacity',
                  v === null ? 'bg-rule' : cn('rounded-[1px]', last ? 'bg-flame' : QUIET_BAR),
                  active !== null && active !== i && 'opacity-40',
                )}
                style={{ height: h }}
              />
            </span>
          )
        })}
      </div>
      {tips && active !== null && <BarTip text={tips[active]} index={active} count={values.length} />}
    </div>
  )
}

/**
 * The hovered bar's line, above the chart. Anchored to the bar, and kept inside
 * the chart at the edges, where a centred label would be cut off. Every bar
 * chart on the page uses it, so a hover reads the same everywhere.
 */
export function BarTip({ text, index, count }: { text: string | undefined; index: number; count: number }) {
  if (!text) return null
  const at = (index + 0.5) / count
  return (
    <span
      role="tooltip"
      className={cn(
        'pointer-events-none absolute bottom-full z-10 mb-1.5 whitespace-nowrap rounded-[3px] bg-ink px-2 py-1 font-mono text-[10.5px] tabular-nums text-paper',
        at < 0.25 ? 'translate-x-0' : at > 0.75 ? '-translate-x-full' : '-translate-x-1/2',
      )}
      style={{ left: at < 0.25 ? `${(index / count) * 100}%` : at > 0.75 ? `${((index + 1) / count) * 100}%` : `${at * 100}%` }}
    >
      {text}
    </span>
  )
}

/**
 * "Oct 3" for a one-day bucket, "Oct 3 – Oct 9" otherwise, then the value: the
 * line a hovered bar shows. `previous` adds the same span of the window before.
 */
export function useBarTip() {
  const t = useTranslations('analytics.v2.bars')
  const shortDate = useShortDate()
  return React.useCallback(
    (range: { start: string; end: string }, value: string | null, previous?: string | null): string => {
      const when = range.start === range.end ? shortDate(range.start) : `${shortDate(range.start)} – ${shortDate(range.end)}`
      const now = value === null ? t('notMeasured', { when }) : t('value', { when, value })
      return previous ? t('withPrevious', { line: now, previous }) : now
    },
    [t, shortDate],
  )
}

/**
 * Small multiples: each bucket's previous-window bar (ghost) beside its
 * current one. The newest current bar is flame, the rest ink-quiet, as drawn.
 */
export function GhostBars({
  buckets,
  tip,
  compare = true,
  height = 70,
  className,
}: {
  buckets: Bucket[]
  /** The hovered bucket's line; see `useBarTip`. */
  tip?: (bucket: Bucket) => string
  /** Draw the previous window's ghost beside each bucket. */
  compare?: boolean
  height?: number
  className?: string
}) {
  const [active, setActive] = React.useState<number | null>(null)
  const peak = Math.max(0, ...buckets.flatMap((b) => (compare ? [b.value ?? 0, b.previous ?? 0] : [b.value ?? 0])))
  const h = (v: number | null) => (v === null || peak <= 0 ? 0 : Math.max((Math.max(v, 0) / peak) * height, 2))
  return (
    <div className={cn('relative w-full', className)} style={{ height }} onMouseLeave={() => setActive(null)}>
      <div className="flex h-full w-full items-end gap-1 border-b border-rule" aria-hidden>
        {buckets.map((b, i) => (
          <div
            key={b.start}
            className={cn('flex h-full flex-1 items-end gap-px transition-opacity', active !== null && active !== i && 'opacity-40')}
            onMouseEnter={tip ? () => setActive(i) : undefined}
          >
            {compare && <span className={cn('flex-1 opacity-70', QUIET_BAR)} style={{ height: h(b.previous) }} />}
            <span
              className={cn('flex-1', i === buckets.length - 1 ? 'bg-flame' : 'bg-[#CFC6B8]')}
              style={{ height: h(b.value) }}
            />
          </div>
        ))}
      </div>
      {tip && active !== null && <BarTip text={tip(buckets[active])} index={active} count={buckets.length} />}
    </div>
  )
}

/** A platform's real logo, as the rest of the app draws it. */
export function PlatformLogo({ platform, size = 14 }: { platform: string; size?: number }) {
  const logo = getPlatformLogo(platform)
  if (!logo) return null
  return <Image src={logo} alt="" width={size} height={size} className="shrink-0" />
}

/** A short date in the reader's locale, from a YYYY-MM-DD key or ISO stamp. */
export function useShortDate() {
  const locale = useLocale()
  return React.useCallback(
    (value: string) => {
      const d = value.length === 10 ? new Date(`${value}T00:00:00`) : new Date(value)
      return d.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
    },
    [locale],
  )
}

/** The reuse link: a new draft seeded from a published post. */
export function reuseHref(workspaceId: string, postId: string): string {
  return `/workspace/${workspaceId}/compose?postId=${encodeURIComponent(postId)}&reuse=true`
}
