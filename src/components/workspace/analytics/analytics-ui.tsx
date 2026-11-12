'use client'

import * as React from 'react'
import Image from 'next/image'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getPlatformLogo } from '@/lib/platform-utils'
import { formatDuration } from '@/lib/metrics/format-duration'
import { isRateMetric, type KeyMetric } from '@/lib/metrics/key-metric'
import type { ReachBasis } from '@/lib/metrics/metric-model'
import { reachBasisFor } from '@/lib/metrics/capabilities'

/**
 * The pieces every analytics section shares: the number formats, the change
 * badge, metric labels and logos. One place, so a dash means the same thing in
 * every section.
 */

export const DASH = '—'

/** Compact counts, "18.4K", in the reader's locale; a per-reach rate as a percentage. */
export function useCompact() {
  const locale = useLocale()
  return React.useMemo(() => {
    const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
    const plain = new Intl.NumberFormat(locale)
    const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 })
    return (value: number | null | undefined, metric?: KeyMetric | 'followers'): string => {
      if (value === null || value === undefined) return DASH
      if (metric === 'watchTimeSeconds') return formatDuration(value)
      if (metric && metric !== 'followers' && isRateMetric(metric)) return percent.format(value)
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
