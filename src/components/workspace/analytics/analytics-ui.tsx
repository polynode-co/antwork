'use client'

import * as React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { PanelHeader, panelClass } from '@/components/ui/app-surface'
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

/** A ruled panel with the design's `[TITLE]` head and a quiet note on the right. */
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
      <PanelHeader
        look="landing"
        title={title}
        actions={
          actions ??
          (note ? (
            <span className="hidden truncate font-mono text-[10.5px] text-ink-muted sm:inline">{note}</span>
          ) : undefined)
        }
      />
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

/** A change in the design's mono, green up, red down, muted flat. */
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
  return (
    <span
      className={cn(
        'whitespace-nowrap font-mono text-[11px] tabular-nums',
        direction === null || direction === 0 ? 'text-ink-muted' : direction > 0 ? 'text-ok' : 'text-danger',
        className,
      )}
    >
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
  height = 34,
  gap = 3,
  className,
}: {
  values: (number | null)[]
  height?: number
  gap?: number
  className?: string
}) {
  const peak = Math.max(0, ...values.map((v) => v ?? 0))
  return (
    <div className={cn('flex w-full items-end', className)} style={{ height, gap }} aria-hidden>
      {values.map((v, i) => {
        const last = i === values.length - 1
        if (v === null) return <span key={i} className="h-[2px] flex-1 bg-rule" />
        const h = peak > 0 ? Math.max((Math.max(v, 0) / peak) * height, 2) : 2
        return (
          <span
            key={i}
            className={cn('flex-1 rounded-[1px]', last ? 'bg-flame' : QUIET_BAR)}
            style={{ height: h }}
          />
        )
      })}
    </div>
  )
}

/**
 * Small multiples: each bucket's previous-window bar (ghost) beside its
 * current one. The newest current bar is flame, the rest ink-quiet, as drawn.
 */
export function GhostBars({
  buckets,
  height = 70,
  className,
}: {
  buckets: Bucket[]
  height?: number
  className?: string
}) {
  const peak = Math.max(0, ...buckets.flatMap((b) => [b.value ?? 0, b.previous ?? 0]))
  const h = (v: number | null) => (v === null || peak <= 0 ? 0 : Math.max((Math.max(v, 0) / peak) * height, 2))
  return (
    <div
      className={cn('flex w-full items-end gap-1 border-b border-rule', className)}
      style={{ height }}
      aria-hidden
    >
      {buckets.map((b, i) => (
        <div key={b.start} className="flex h-full flex-1 items-end gap-px">
          <span className={cn('flex-1 opacity-70', QUIET_BAR)} style={{ height: h(b.previous) }} />
          <span
            className={cn('flex-1', i === buckets.length - 1 ? 'bg-flame' : 'bg-[#CFC6B8]')}
            style={{ height: h(b.value) }}
          />
        </div>
      ))}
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
