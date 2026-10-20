'use client'

import * as React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { PlatformSummary } from '@/lib/metrics/performance'
import { formatRate } from '@/lib/metrics/analytics-summary'
import { UNATTRIBUTED } from '@/lib/metrics/resolve-platform'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { PanelHeader, panelClass } from '@/components/ui/app-surface'

/**
 * Engagement by network, one ruled cell each.
 *
 * Engagement is the headline because it is safe to total: likes, comments and
 * shares mean the same thing everywhere, so each cell's share of the whole is a
 * real fraction rather than a mix of units. Views are not totalled here for
 * the reason the KPI row spells out.
 *
 * A cell is also the platform filter, as the donut it replaced was: one click
 * narrows the page to that network, a second click clears it.
 */
export function NetworkRow({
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

  const cells = React.useMemo(() => {
    const total = platforms.reduce((sum, p) => sum + (p.engagement ?? 0), 0)
    return [...platforms]
      .sort((a, b) => (b.engagement ?? -1) - (a.engagement ?? -1))
      .map((p) => ({
        platform: p.platform,
        engagement: p.engagement,
        rate: p.rate,
        share: total > 0 && p.engagement !== null ? p.engagement / total : null,
      }))
  }, [platforms])

  return (
    <div className={panelClass('flex flex-col')}>
      <PanelHeader look="landing"
        title={t('title')}
        actions={
          <span className="font-mono text-[10px] text-[#8C857D]">
            {t('count', { count: cells.length })}
          </span>
        }
      />

      {cells.length === 0 ? (
        <p className="py-8 text-center font-sans text-[13px] text-ink-muted">{t('empty')}</p>
      ) : (
        <div
          className="grid grid-cols-2 gap-px bg-rule sm:grid-cols-3 lg:[grid-template-columns:repeat(var(--cols),minmax(0,1fr))]"
          // One row for up to eight networks (every platform Antwork publishes
          // to), two even rows past that, so no cell is left alone on a line.
          style={{ '--cols': cells.length <= 8 ? cells.length : Math.ceil(cells.length / 2) } as React.CSSProperties}
        >
          {cells.map((cell) => {
            const active = selected === cell.platform
            const brand = PLATFORM_BRAND[cell.platform as SocialPlatform]
            const name =
              cell.platform === UNATTRIBUTED ? t('unattributed') : (brand?.name ?? cell.platform)

            return (
              <button
                key={cell.platform}
                type="button"
                disabled={!onSelect}
                aria-pressed={active}
                title={active ? t('clearFilter', { name }) : t('filterTo', { name })}
                onClick={() => onSelect?.(active ? undefined : cell.platform)}
                className={cn(
                  'flex min-w-0 flex-col gap-2 px-4 py-4 text-left transition-colors sm:px-5',
                  active ? 'bg-flame-tint' : 'bg-paper',
                  onSelect && !active && 'hover:bg-band cursor-pointer',
                  'disabled:cursor-default focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-flame/40'
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {brand && <Image src={brand.logo} alt="" width={14} height={14} className="shrink-0" />}
                  <span className="truncate font-sans text-[13px] font-semibold text-ink">{name}</span>
                </span>
                <span className="font-ibm-plex font-light text-[28px] leading-none tracking-[-0.02em] text-ink tabular-nums sm:text-[32px]">
                  {cell.engagement === null ? '—' : cell.engagement.toLocaleString()}
                </span>
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#8C857D] tabular-nums">
                  {t('engaged', { rate: formatRate(cell.rate) })}
                  {cell.share !== null && ` · ${t('share', { pct: Math.round(cell.share * 100) })}`}
                </span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
