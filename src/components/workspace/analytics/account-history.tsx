'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { SeriesPair } from '@/lib/metrics/account-series'
import {
  bucketPair,
  postsPerBucket,
  type Bucket,
  type Granularity,
} from '@/lib/metrics/analytics-buckets'
import type { KeyMetric } from '@/lib/metrics/key-metric'
import {
  AnalyticsPanel,
  BarTip,
  ChangeText,
  DASH,
  GhostBars,
  QUIET_BAR,
  useCompact,
  useBarTip,
  useShortDate,
  METRIC_LABEL,
} from './analytics-ui'

/** One metric of one account, as the strip, the chart and the multiples use it. */
export interface AccountMetric {
  key: KeyMetric | 'followers'
  label: string
  /** The strip's number: earned in the window, or the follower count. */
  value: number | null
  /** The strip's change, already formatted ("+11%", "+184"), and its sign. */
  changeText: string | null
  direction: number | null
  /** Daily values for both windows. Absent when nothing was measured. */
  pair?: SeriesPair
  /** Why there is no number, when there is none. */
  reason?: string
  /** Where the chart's numbers come from, said under it. */
  source: string
}

/**
 * Every metric this account's platform supports, with its change on the
 * previous window. Selecting one draws its history below.
 */
export function MetricStrip({
  metrics,
  selected,
  onSelect,
}: {
  metrics: AccountMetric[]
  selected: AccountMetric['key']
  onSelect: (key: AccountMetric['key']) => void
}) {
  const fmt = useCompact()
  return (
    // A grid that wraps, not one row that scrolls sideways: with a dozen
    // metrics (Instagram) the cells were squeezed until labels truncated and
    // the change spilled into the next cell (2026-10-23). Cells stretch to fill
    // a row, so five metrics span the width instead of leaving a gap.
    <div className="grid grid-cols-2 border-l border-t border-rule sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
      {metrics.map((m) => {
        const active = m.key === selected
        return (
          <button
            key={m.key}
            type="button"
            aria-pressed={active}
            onClick={() => onSelect(m.key)}
            title={m.reason}
            className={cn(
              'flex min-w-0 flex-col gap-1.5 border-b border-r border-rule px-4 py-3.5 text-left transition-colors',
              active ? 'bg-flame-tint shadow-[inset_0_0_0_1.5px_#FF6D1F]' : 'bg-paper hover:bg-band',
            )}
          >
            <span className={cn('font-sans text-[12.5px] font-semibold leading-tight', active ? 'text-flame' : 'text-ink-soft')}>
              {m.label}
            </span>
            <span className="font-ibm-plex text-[26px] font-light leading-none text-ink tabular-nums">
              {m.value === null ? DASH : fmt(m.value, m.key === 'followers' ? undefined : m.key)}
            </span>
            <span className="flex min-h-[20px] items-center">
              <ChangeText text={m.changeText} direction={m.direction} />
            </span>
          </button>
        )
      })}
    </div>
  )
}

const GRANULARITIES: Granularity[] = ['day', 'week', 'month']

/** A round ceiling for the y axis: 37 → 40, 1,240 → 1,500. */
function niceCeiling(value: number): number {
  if (value <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(value))
  const step = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((s) => s * power >= value) ?? 10
  return step * power
}

/**
 * The selected metric's history: this window's buckets in flame, with a dot
 * under each bucket for every post that went out in it. With `compare` on,
 * each bucket has the same span of the previous window beside it in grey.
 *
 * Comparing is off by default: two bars per bucket made every chart read as
 * a puzzle before it read as a trend (2026-10-23).
 */
export function HistoryChart({
  metric,
  days,
  publishedDays,
  granularity,
  onGranularity,
  compare,
  onCompare,
  className,
  below,
}: {
  metric: AccountMetric
  days: string[]
  publishedDays: string[]
  granularity: Granularity
  onGranularity: (g: Granularity) => void
  compare: boolean
  onCompare: (on: boolean) => void
  className?: string
  /** Drawn under the chart, told which bucket is hovered (null when none): the overview's by-account list. */
  below?: (hovered: Bucket | null) => React.ReactNode
}) {
  const t = useTranslations('analytics.v2.history')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const [hovered, setHovered] = React.useState<number | null>(null)
  const barTip = useBarTip()

  const buckets: Bucket[] = metric.pair ? bucketPair(days, metric.pair.current, metric.pair.previous, granularity) : []
  const posts = postsPerBucket(buckets, publishedDays)
  const peak = Math.max(0, ...buckets.flatMap((b) => (compare ? [b.value ?? 0, b.previous ?? 0] : [b.value ?? 0])))
  const top = niceCeiling(peak)
  const ticks = [top, (top * 3) / 4, top / 2, top / 4, 0]
  const hasData = buckets.some((b) => b.value !== null || (compare && b.previous !== null))
  const best = buckets.reduce<Bucket | null>((a, b) => (b.value !== null && (a === null || b.value > (a.value as number)) ? b : a), null)
  const fmtValue = (v: number | null) => fmt(v, metric.key === 'followers' ? undefined : metric.key)
  const labelEvery = Math.max(1, Math.ceil(buckets.length / 5))

  return (
    <AnalyticsPanel
      title={t('title', { metric: metric.label })}
      className={className}
      actions={
        <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
          <CompareSwitch on={compare} onChange={onCompare} label={t('compare', { days: days.length })} />
          <div role="group" aria-label={t('granularity')} className="flex items-center gap-3">
            {GRANULARITIES.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={granularity === g}
                onClick={() => onGranularity(g)}
                className={cn(
                  'font-mono text-[10px] uppercase tracking-[0.08em]',
                  granularity === g ? 'text-ink underline underline-offset-4' : 'text-ink-muted hover:text-ink',
                )}
              >
                {t(g)}
              </button>
            ))}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-2.5 px-4 pb-4 pt-[18px] sm:px-5">
        <div className="flex flex-wrap items-center gap-x-[18px] gap-y-1.5">
          <Legend swatch="bg-flame" text={metric.label} />
          {compare && <Legend swatch={QUIET_BAR} text={t('previous', { days: days.length })} />}
          <Legend swatch="bg-ink rounded-full" text={t('posted')} />
        </div>

        {!hasData ? (
          <p className="py-12 text-center font-sans text-[13px] text-ink-muted">{metric.reason ?? t('empty')}</p>
        ) : (
          <>
            <div className="flex h-[220px] w-full">
              <div className="flex w-9 shrink-0 flex-col justify-between pb-[18px] pr-1.5 text-right">
                {ticks.map((v) => (
                  <span key={v} className="font-mono text-[9.5px] leading-none text-ink-muted tabular-nums">
                    {fmtValue(v)}
                  </span>
                ))}
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div
                  className="relative flex min-h-0 flex-1 items-end border-b border-rule px-2"
                  style={{ gap: buckets.length > 40 ? 2 : buckets.length > 20 ? 4 : 10 }}
                  onMouseLeave={() => setHovered(null)}
                >
                  {buckets.map((b, i) => (
                    <div
                      key={b.start}
                      className={cn(
                        'flex h-full min-w-0 flex-1 items-end gap-[3px] transition-opacity',
                        hovered !== null && hovered !== i && 'opacity-40',
                      )}
                      onMouseEnter={() => setHovered(i)}
                    >
                      {compare && (
                        <span className={cn('flex-1', QUIET_BAR)} style={{ height: `${b.previous === null ? 0 : (Math.max(b.previous, 0) / top) * 100}%` }} />
                      )}
                      <span
                        className={cn('flex-1', b.value === null ? 'border-t border-dashed border-rule-strong' : 'bg-flame', b.partial && 'opacity-60')}
                        style={{ height: b.value === null ? 2 : `${(Math.max(b.value, 0) / top) * 100}%` }}
                      />
                    </div>
                  ))}
                  {/* The same one-line readout as the every-metric grid, plus the posts that went out. */}
                  {hovered !== null && buckets[hovered] && (
                    <BarTip
                      index={hovered}
                      count={buckets.length}
                      text={`${barTip(
                        buckets[hovered],
                        buckets[hovered].value === null ? null : fmtValue(buckets[hovered].value),
                        compare ? (buckets[hovered].previous === null ? null : fmtValue(buckets[hovered].previous)) : undefined,
                      )} · ${t('postsCount', { count: posts[hovered] })}`}
                    />
                  )}
                </div>
                <div className="flex h-[18px] px-2 pt-1.5" style={{ gap: buckets.length > 40 ? 2 : buckets.length > 20 ? 4 : 10 }} aria-hidden>
                  {posts.map((n, i) => (
                    <span key={buckets[i].start} className="flex min-w-0 flex-1 justify-center gap-[3px] overflow-hidden">
                      {Array.from({ length: Math.min(n, 4) }, (_, k) => (
                        <span key={k} className="h-[5px] w-[5px] shrink-0 rounded-full bg-ink" />
                      ))}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex pl-11 pr-2">
              {buckets.map((b, i) => (
                <span key={b.start} className="min-w-0 flex-1 overflow-visible whitespace-nowrap font-mono text-[9.5px] uppercase text-ink-muted">
                  {i % labelEvery === 0 ? shortDate(b.start) : ''}
                </span>
              ))}
            </div>
          </>
        )}

        <p className="flex items-start gap-2 bg-band px-2.5 py-2 font-sans text-[12.5px] leading-[1.45] text-ink">
          <Info size={14} className="mt-px shrink-0 text-ok" aria-hidden />
          <span>
            {best && best.value !== null ? `${t(`best.${granularity}`, { date: shortDate(best.start), value: fmtValue(best.value) })} ` : ''}
            {metric.source}
          </span>
        </p>
        {below?.(hovered === null ? null : (buckets[hovered] ?? null))}
      </div>
    </AnalyticsPanel>
  )
}

/** A labelled on/off switch: "Compare with previous 30 days". */
export function CompareSwitch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex items-center gap-2 font-sans text-[12px] font-medium text-ink-soft hover:text-ink"
    >
      <span
        aria-hidden
        className={cn('relative h-[18px] w-[32px] shrink-0 rounded-full transition-colors', on ? 'bg-ink' : 'bg-rule-strong')}
      >
        <span
          className={cn(
            'absolute left-0 top-[2px] h-[14px] w-[14px] rounded-full bg-paper shadow-sm transition-transform',
            on ? 'translate-x-[16px]' : 'translate-x-[2px]',
          )}
        />
      </span>
      {label}
    </button>
  )
}

function Legend({ swatch, text }: { swatch: string; text: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={cn('h-2.5 w-2.5 rounded-[1px]', swatch)} aria-hidden />
      <span className="font-sans text-[12px] text-ink-soft">{text}</span>
    </span>
  )
}

/**
 * Every other metric as a small chart, this window beside the last. Selecting
 * one moves it into the big chart above.
 */
export function AllMetrics({
  metrics,
  days,
  granularity,
  compare,
  onSelect,
}: {
  metrics: AccountMetric[]
  days: string[]
  granularity: Granularity
  /** The big chart's comparison switch: ghost bars only when it is on. */
  compare: boolean
  onSelect: (key: AccountMetric['key']) => void
}) {
  const t = useTranslations('analytics.v2.allMetrics')
  const fmt = useCompact()
  const shortDate = useShortDate()
  const barTip = useBarTip()
  if (metrics.length === 0) return null

  return (
    <AnalyticsPanel
      title={t(granularity === 'day' ? 'titleDaily' : granularity === 'month' ? 'titleMonthly' : 'titleWeekly')}
      note={t(compare ? 'sub' : 'subPlain', { unit: t(`unit.${granularity}`), days: days.length })}
    >
      {/* Ruled by each cell's own right and bottom edge, clipped at the panel's,
          not by a gap over a grey background: an incomplete last row left a
          grey block where the missing cells would be. */}
      <div className="overflow-hidden">
        <div className="-mb-px -mr-px grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3">
          {metrics.map((m) => {
            const buckets = m.pair ? bucketPair(days, m.pair.current, m.pair.previous, granularity) : []
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => onSelect(m.key)}
                className="flex min-w-0 flex-col gap-2.5 border-b border-r border-rule bg-paper px-[18px] py-4 text-left transition-colors hover:bg-band"
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="flex flex-col gap-0.5">
                    <span className={METRIC_LABEL}>{m.label}</span>
                    <span className="font-ibm-plex text-[22px] font-light leading-none text-ink tabular-nums">
                      {m.value === null ? DASH : fmt(m.value, m.key === 'followers' ? undefined : m.key)}
                    </span>
                  </span>
                  <ChangeText text={m.changeText} direction={m.direction} />
                </span>
                {buckets.length ? (
                  <GhostBars
                    buckets={buckets}
                    compare={compare}
                    tip={(b) => {
                      const show = (v: number | null) => (v === null ? null : fmt(v, m.key === 'followers' ? undefined : m.key))
                      return barTip(b, show(b.value), compare ? show(b.previous) : undefined)
                    }}
                  />
                ) : (
                  <span className="flex h-[70px] items-center font-sans text-[11.5px] text-ink-muted">{m.reason}</span>
                )}
                {buckets.length > 0 && (
                  <span className="flex justify-between font-mono text-[9px] uppercase text-ink-muted">
                    <span>{shortDate(days[0])}</span>
                    <span>{shortDate(days[days.length - 1])}</span>
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </AnalyticsPanel>
  )
}

/** "Instagram's own daily figures" vs the snapshot estimate, said plainly. */
export function useSourceLine() {
  const t = useTranslations('analytics.v2.history')
  return (kind: 'followers' | 'platform' | 'mixed' | 'estimated', platform: string, since?: string) =>
    kind === 'followers'
      ? t('sourceFollowers')
      : kind === 'platform'
        ? t('sourcePlatform', { platform: getPlatformDisplayName(platform) })
        : kind === 'mixed'
          ? t('sourceMixed', { platform: getPlatformDisplayName(platform), date: since ?? '' })
          : t('sourceEstimated')
}
