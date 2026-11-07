'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { AccountStatus } from '@/lib/metrics/analytics-overview'
import type { PerformanceAccount } from '@/lib/metrics/performance'
import { formatRate, TIME_BANDS, WEEKDAYS, type SlotHeatmap } from '@/lib/metrics/analytics-summary'
import { ChartTip, Sparkline, TipRow } from './charts'
import { PlatformLogo, useCompact, useShortDate } from './analytics-ui'

/** The white card every analytics section sits in. */
export function ChartCard({
  title,
  actions,
  className,
  children,
}: {
  title?: React.ReactNode
  actions?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-4 rounded-xl border border-rule bg-white p-6', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-3">
          {title && <h2 className="font-sans text-[15px] font-semibold text-ink">{title}</h2>}
          {actions && <div className="flex items-center gap-3">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  )
}

export type Tone = 'up' | 'down' | 'flat'

export function toneOf(n: number | null): Tone {
  if (n === null || n === 0) return 'flat'
  return n > 0 ? 'up' : 'down'
}

/** "+31%" in a pill, green up, red down. */
export function DeltaBadge({ text, tone }: { text: string; tone: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 font-sans text-[12px] font-semibold tabular-nums',
        tone === 'up' && 'bg-[#E8F3EC] text-[#2F7D4F]',
        tone === 'down' && 'bg-[#FBEDEA] text-[#B3261E]',
        tone === 'flat' && 'bg-band text-ink-soft',
      )}
    >
      {tone === 'up' && <ArrowUpRight size={12} aria-hidden />}
      {tone === 'down' && <ArrowDownRight size={12} aria-hidden />}
      {text}
    </span>
  )
}

export interface Kpi {
  key: string
  label: string
  value: string
  delta: { text: string; tone: Tone } | null
  spark: readonly (number | null)[]
  /** Under the number when there is nothing to show, e.g. "Not measured yet". */
  note?: string
}

/** The four scorecards; a click charts that metric below. */
export function KpiCards({
  kpis,
  selected,
  onSelect,
  days,
}: {
  kpis: Kpi[]
  selected: string
  onSelect: (key: string) => void
  /** The window's days, so hovering a trend line names the day and its value. */
  days: readonly string[]
}) {
  const fmt = useCompact()
  const shortDate = useShortDate()
  const labels = React.useMemo(() => days.map((d) => shortDate(d)), [days, shortDate])
  return (
    <div className="grid w-full grid-cols-2 gap-4 lg:grid-cols-4">
      {kpis.map((k) => {
        const on = k.key === selected
        return (
          <button
            key={k.key}
            type="button"
            onClick={() => onSelect(k.key)}
            aria-pressed={on}
            className={cn(
'cursor-pointer',
              'flex min-w-0 flex-col gap-2.5 rounded-xl border bg-white p-5 text-left transition-colors',
              on ? 'border-flame ring-1 ring-flame' : 'border-rule hover:border-[#D8D3C9]',
            )}
          >
            <span className="flex w-full items-center justify-between gap-2">
              <span className="truncate font-sans text-[13px] text-ink-soft">{k.label}</span>
              {k.delta && <DeltaBadge text={k.delta.text} tone={k.delta.tone} />}
            </span>
            <span className="font-sans text-[28px] font-semibold leading-none tabular-nums text-ink">{k.value}</span>
            {k.note ? (
              <span className="flex h-11 items-end font-sans text-[12px] text-ink-faint">{k.note}</span>
            ) : (
              <Sparkline
                values={k.spark}
                color={k.delta?.tone === 'down' ? '#B3261E' : undefined}
                labels={labels}
                format={(v) => fmt(v)}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

/** A segmented switch, the account page's metric picker above its chart. */
export function Segments<T extends string>({
  items,
  value,
  onChange,
}: {
  items: Array<{ key: T; label: string }>
  value: T
  onChange: (key: T) => void
}) {
  return (
    <div className="inline-flex rounded-lg bg-[#F1EDE5] p-[3px]" role="tablist">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          role="tab"
          aria-selected={it.key === value}
          onClick={() => onChange(it.key)}
          className={cn(
'cursor-pointer',
            'rounded-md px-2.5 py-1 font-sans text-[12px] font-medium transition-colors',
            it.key === value ? 'border border-rule bg-white font-semibold text-ink' : 'text-ink-soft hover:text-ink',
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  )
}

export function Legend({ items }: { items: Array<{ id?: string; label: string; color: string; line?: boolean; platform?: string }> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((it) => (
        <span key={it.id ?? it.label} className="flex items-center gap-1.5 font-sans text-[12px] text-ink-soft">
          <span className={it.line ? 'h-[3px] w-3.5 rounded-full' : 'h-2 w-2 rounded-sm'} style={{ background: it.color }} />
          {it.platform && <PlatformLogo platform={it.platform} size={12} />}
          {it.label}
        </span>
      ))}
    </div>
  )
}

/**
 * When posts did best: weekday rows, four-hour columns, cell colour by mean
 * engagement rate. An empty slot is grey, never the palest orange.
 */
export function HeatmapCard({ heatmap, className }: { heatmap: SlotHeatmap; className?: string }) {
  const t = useTranslations('analytics.v2')
  const locale = useLocale()
  const day = (weekday: number) =>
    new Date(2024, 0, 1 + ((weekday + 6) % 7)).toLocaleDateString(locale, { weekday: 'short' })
  const slot = (weekday: number, band: string) => heatmap.slots.find((s) => s.weekday === weekday && s.bandKey === band)
  const peak = heatmap.peak ?? 0
  const [hover, setHover] = React.useState<{ wd: number; band: string; left: number; top: number } | null>(null)
  const hovered = hover ? slot(hover.wd, hover.band) : undefined
  const hoverWhere = hover
    ? `${day(hover.wd)} ${TIME_BANDS.find((b) => b.key === hover.band)?.startHour}:00–${TIME_BANDS.find((b) => b.key === hover.band)?.endHour}:00`
    : ''
  return (
    <ChartCard title={t('timing.cTitle')} className={className}>
      <div className="relative flex w-full flex-col gap-1" onMouseLeave={() => setHover(null)}>
        {hover && (
          <ChartTip left={hover.left} top={hover.top}>
            <span className="font-semibold text-ink">{hoverWhere}</span>
            {hovered && hovered.rate !== null ? (
              <>
                <TipRow label={t('timing.cRate')} value={formatRate(hovered.rate)} />
                <TipRow label={t('timing.cPosts')} value={hovered.posts} />
              </>
            ) : (
              <span className="text-ink-soft">{t('timing.cEmpty')}</span>
            )}
          </ChartTip>
        )}
        <div className="flex w-full gap-1 pl-9">
          {TIME_BANDS.map((b) => (
            <span key={b.key} className="flex-1 text-center font-sans text-[10.5px] text-ink-faint">
              {b.startHour}–{b.endHour}
            </span>
          ))}
        </div>
        {WEEKDAYS.map((wd, row) => (
          <div key={wd} className="flex w-full items-center gap-1">
            <span className="w-8 shrink-0 font-sans text-[11px] text-ink-faint">{day(wd)}</span>
            {TIME_BANDS.map((b, col) => {
              const s = slot(wd, b.key)
              const best = heatmap.best && heatmap.best.weekday === wd && heatmap.best.bandKey === b.key
              const level = s?.rate != null && peak > 0 ? s.rate / peak : null
              const on = hover?.wd === wd && hover.band === b.key
              return (
                <span
                  key={b.key}
                  onMouseEnter={() =>
                    setHover({ wd, band: b.key, left: ((col + 0.5) / TIME_BANDS.length) * 100, top: 20 + row * 28 })
                  }
                  className={cn(
                    'h-6 flex-1 cursor-pointer rounded transition-transform',
                    best && 'ring-2 ring-ink ring-offset-1',
                    on && 'scale-110 ring-2 ring-flame ring-offset-1',
                  )}
                  style={{
                    background: level === null ? '#F6F2EC' : `rgba(255, 109, 31, ${(0.15 + level * 0.85).toFixed(2)})`,
                  }}
                />
              )
            })}
          </div>
        ))}
      </div>
    </ChartCard>
  )
}

/** "Instagram", or "LinkedIn page" for a LinkedIn organization. */
export function useAccountKind() {
  const t = useTranslations('analytics.v2.accounts')
  return (account: Pick<PerformanceAccount, 'platform' | 'accountType'>) =>
    account.platform === 'linkedin' && account.accountType === 'organization'
      ? t('linkedinPage')
      : getPlatformDisplayName(account.platform)
}

const CHIP: Record<AccountStatus, string> = {
  live: 'bg-[#E8F3EC] text-[#2F7D4F]',
  collecting: 'bg-band text-ink-soft',
  followersUnsupported: 'bg-band text-ink-soft',
  review: 'bg-[#FFF1E8] text-[#C2410C]',
  scope: 'bg-[#FFF1E8] text-[#C2410C]',
  reconnect: 'bg-[#FBEDEA] text-[#B3261E]',
  disconnected: 'bg-band text-ink-soft',
}

/** What state an account's numbers are in, as one pill. */
export function StatusChip({ status, platform, since }: { status: AccountStatus; platform: string; since?: string | null }) {
  const t = useTranslations('analytics.v2.status')
  const shortDate = useShortDate()
  const text =
    status === 'review'
      ? t(platform === 'instagram' || platform === 'threads' ? 'reviewMeta' : 'review')
      : status === 'scope'
        ? t('scope', { platform: getPlatformDisplayName(platform) })
        : status === 'collecting' && since
          ? t('collectingSince', { date: shortDate(since) })
          : t(status)
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 font-sans text-[12px] font-semibold', CHIP[status])}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {text}
    </span>
  )
}
