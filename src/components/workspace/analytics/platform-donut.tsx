'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { PlatformSummary } from '@/lib/metrics/performance'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'

/** Ramp from the brand flame down to the neutral rule, in share order. */
const RAMP = ['#FF6D1F', '#FF9A5C', '#FFC199', '#E5E2DC']

function arc(cx: number, cy: number, r: number, from: number, to: number) {
  const point = (angle: number) => {
    const rad = ((angle - 90) * Math.PI) / 180
    return `${cx + r * Math.cos(rad)} ${cy + r * Math.sin(rad)}`
  }
  const large = to - from > 180 ? 1 : 0
  return `M ${point(from)} A ${r} ${r} 0 ${large} 1 ${point(to)}`
}

/**
 * Engagement split by platform.
 *
 * Safe to total, unlike impressions: likes, comments and shares mean the same
 * thing everywhere, so the centre figure is a real sum rather than a mix of
 * units.
 *
 * Drawn as stroked arcs rather than clip-paths so the ring survives any
 * container width without the segments drifting apart.
 */
export function PlatformDonut({
  platforms,
  selected,
  onSelect,
}: {
  platforms: PlatformSummary[]
  /** The platform the whole page is currently narrowed to, if any. */
  selected?: string
  /** Toggles that narrowing. Passing the selected platform again clears it. */
  onSelect?: (platform: string | undefined) => void
}) {
  const t = useTranslations('analytics.donut')

  const slices = React.useMemo(() => {
    const withEngagement = platforms
      .filter((p) => p.engagement !== null && p.engagement > 0)
      .sort((a, b) => (b.engagement as number) - (a.engagement as number))
    const total = withEngagement.reduce((sum, p) => sum + (p.engagement as number), 0)

    let cursor = 0
    return {
      total,
      items: withEngagement.map((p, i) => {
        const share = total > 0 ? (p.engagement as number) / total : 0
        const from = cursor
        cursor += share * 360
        return {
          platform: p.platform,
          engagement: p.engagement as number,
          share,
          from,
          to: cursor,
          color: RAMP[Math.min(i, RAMP.length - 1)],
        }
      }),
    }
  }, [platforms])

  return (
    <div className="flex w-full shrink-0 flex-col gap-4 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)] lg:w-[378px]">
      <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>

      {slices.total === 0 ? (
        <p className="py-8 text-center font-sans text-[13px] text-ink-muted">{t('empty')}</p>
      ) : (
        <>
          <div className="flex h-[172px] items-center justify-center">
            <div className="relative h-[168px] w-[168px]">
              <svg viewBox="0 0 168 168" className="h-full w-full" role="img" aria-label={t('title')}>
                {slices.items.map((slice) => (
                  <path
                    key={slice.platform}
                    d={arc(84, 84, 68, slice.from, Math.max(slice.to - 1.5, slice.from + 0.5))}
                    stroke={slice.color}
                    strokeWidth={31}
                    fill="none"
                    className={onSelect ? 'cursor-pointer' : undefined}
                    opacity={selected && selected !== slice.platform ? 0.35 : 1}
                    onClick={() => onSelect?.(selected === slice.platform ? undefined : slice.platform)}
                  />
                ))}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-[1px]">
                <span className="font-sans text-[21px] font-bold leading-[21px] text-ink tabular-nums">
                  {slices.total.toLocaleString()}
                </span>
                <span className="font-mono text-[8px] tracking-[0.14em] text-[#8C857D]">
                  {t('total')}
                </span>
              </div>
            </div>
          </div>

          <ul className="flex flex-col">
            {slices.items.map((slice, i) => {
              const active = selected === slice.platform
              const name =
                slice.platform === UNATTRIBUTED
                  ? t('unattributed')
                  : getPlatformDisplayName(slice.platform)

              return (
                <li
                  key={slice.platform}
                  className={i < slices.items.length - 1 ? 'border-b border-rule' : undefined}
                >
                  <button
                    type="button"
                    disabled={!onSelect}
                    aria-pressed={active}
                    title={active ? t('clearFilter', { name }) : t('filterTo', { name })}
                    onClick={() => onSelect?.(active ? undefined : slice.platform)}
                    className={cn(
                      'flex w-full items-center gap-2.5 rounded-[3px] px-[2px] py-2.5 text-left transition-colors',
                      onSelect && 'hover:bg-band cursor-pointer',
                      active && 'bg-flame-tint',
                      'disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40'
                    )}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="flex-1 truncate font-sans text-[13px] text-ink">{name}</span>
                    <span className="font-mono text-[12px] font-semibold text-ink-soft tabular-nums">
                      {slice.engagement.toLocaleString()}
                    </span>
                    <span className="w-[42px] shrink-0 text-right font-mono text-[11px] text-[#8C857D] tabular-nums">
                      {Math.round(slice.share * 100)}%
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </div>
  )
}
