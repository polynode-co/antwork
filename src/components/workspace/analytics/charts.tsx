'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * The analytics charts, drawn as plain SVG and HTML (Analytics v3, MgB71 in
 * antwork.pen, 2026-11-11): ink on paper, grey for what came before, no fills.
 *
 * Every chart takes nullable values: a null is a day nothing was measured, so
 * it is left out, never drawn as zero.
 */

export const INK = '#1A1A1A'
/** The window before, and every quiet bar. */
export const PREVIOUS_FILL = '#E2DDD3'
const QUIET_LINE = '#C9C3B8'

type Values = readonly (number | null)[]

/*
 * Whether the per-day graphs draw the window before beside this one. Off by
 * default (#2998): one series reads at a glance, and the grey bars are there
 * for whoever asks. One preference for every graph, kept in this browser,
 * so turning it on in one graph turns it on in all of them.
 */
const COMPARE_KEY = 'antwork.analytics.comparePrevious'
const COMPARE_EVENT = 'antwork:analytics-compare'

function readCompare(): boolean {
  try {
    return window.localStorage.getItem(COMPARE_KEY) === '1'
  } catch {
    // error-reporting: log-only — storage blocked (private mode): the default, off.
    return false
  }
}

function subscribeCompare(onChange: () => void): () => void {
  window.addEventListener(COMPARE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(COMPARE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The compare preference and its setter, shared by every graph on the page. */
export function useComparePrevious(): [boolean, (on: boolean) => void] {
  const on = React.useSyncExternalStore(subscribeCompare, readCompare, () => false)
  const set = React.useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(COMPARE_KEY, next ? '1' : '0')
    } catch {
      // error-reporting: log-only — not persisted; this page still switches below.
    }
    window.dispatchEvent(new Event(COMPARE_EVENT))
  }, [])
  return [on, set]
}

/** "Compare with the 30 days before", a small switch in a graph's legend row. */
export function CompareToggle({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className="flex items-center gap-1.5 font-sans text-[12px] text-ink-soft transition-colors hover:text-ink"
    >
      <span
        className={cn('relative inline-flex h-[14px] w-[24px] shrink-0 rounded-full border transition-colors', on ? 'border-ink bg-ink' : 'border-rule bg-paper')}
        aria-hidden
      >
        <span className={cn('absolute top-[1px] h-[10px] w-[10px] rounded-full transition-all', on ? 'left-[11px] bg-paper' : 'left-[1px] bg-ink-faint')} />
      </span>
      {label}
    </button>
  )
}

/** A tooltip pinned at `left`% of its relative parent, flipped near the right edge. */
export function ChartTip({ left, top = 0, children }: { left: number; top?: number; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute z-20 flex min-w-[120px] max-w-[260px] flex-col gap-1 rounded-[6px] border border-rule bg-white px-3 py-2 font-sans text-[12px]',
        left > 65 ? '-translate-x-[calc(100%+10px)]' : 'translate-x-[10px]',
      )}
      style={{ left: `${left}%`, top }}
    >
      {children}
    </div>
  )
}

/** One label and value row inside a tooltip, with an optional colour key. */
export function TipRow({ label, value, color }: { label: React.ReactNode; value: React.ReactNode; color?: string }) {
  return (
    <span className="flex items-center justify-between gap-3">
      <span className="flex min-w-0 items-center gap-1.5 text-ink-soft">
        {color && <span className="h-2 w-2 shrink-0 rounded-[2px]" style={{ background: color }} />}
        <span className="truncate">{label}</span>
      </span>
      <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-ink">{value}</span>
    </span>
  )
}

/**
 * The line under a glance number, as Home draws it: the earlier part grey,
 * the most recent third ink, ending in a dot, so "lately" reads at a glance.
 * Unmeasured days are skipped rather than drawn as zero.
 */
export function Sparkline({ values, className }: { values: Values; className?: string }) {
  const W = 150
  const H = 28
  const series = values.filter((v): v is number => v !== null)
  if (series.length < 2) return <div className={cn('h-7', className)} aria-hidden />
  const max = Math.max(...series)
  const min = Math.min(...series)
  const span = max - min || 1
  const pts = series.map((v, i) => [3 + (i * (W - 6)) / (series.length - 1), H - 3 - ((v - min) / span) * (H - 6)] as const)
  const cut = Math.floor(pts.length * 0.65)
  const d = (list: ReadonlyArray<readonly [number, number]>) =>
    'M' + list.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')
  const [lx, ly] = pts[pts.length - 1]
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={cn('h-7 w-full max-w-[150px] overflow-visible', className)} aria-hidden>
      <path d={d(pts.slice(0, cut + 1))} fill="none" stroke={QUIET_LINE} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d(pts.slice(cut))} fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r={3} fill={INK} />
    </svg>
  )
}

/** A round step for an axis: 1, 2, 2.5 or 5 times a power of ten. */
function niceStep(raw: number): number {
  if (raw <= 0) return 1
  const power = 10 ** Math.floor(Math.log10(raw))
  const f = raw / power
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
  return Math.max(1, nice * power)
}

/** How many days apart the date labels under a per-day chart sit. */
function labelEvery(days: number): number {
  if (days <= 10) return 1
  if (days <= 45) return 7
  if (days <= 120) return 14
  return 30
}

/** Percent of a day's slot left empty between days, whatever the window. */
const SLOT_GAP = 20

/** The chart's plot height: taller on desktop, still readable on a phone. */
const PLOT_HEIGHT = 'h-[220px] md:h-[320px]'

/**
 * One metric per day, this window against the one before: each day's earlier
 * bar (grey) beside its current one (ink). Bars grow from zero both ways, so a
 * day that lost followers reads as a loss.
 *
 * The bars fill 80% of each day's slot, alone or as a pair, so consecutive
 * days sit next to each other at 7, 30 or 90 days, and only a day with no
 * value (or a real zero) reads as a gap.
 */
export function PairedBars({
  current,
  previous,
  days,
  format,
  dateLabel,
  labels,
  emptyText,
}: {
  current: Values
  previous?: Values
  days: readonly string[]
  format: (v: number) => string
  dateLabel: (day: string) => string
  labels: { current: string; previous: string }
  emptyText: string
}) {
  const [hover, setHover] = React.useState<number | null>(null)
  const n = days.length
  const all = [...current, ...(previous ?? [])].filter((v): v is number => v !== null)
  if (n === 0 || all.length === 0) {
    return <p className="flex h-[110px] items-center font-sans text-[13px] text-ink-soft md:h-[160px]">{emptyText}</p>
  }
  const inner = 100 - SLOT_GAP
  const width = previous ? inner / 2 : inner
  const start = SLOT_GAP / 2
  const step = niceStep((Math.max(0, ...all) - Math.min(0, ...all)) / 3)
  const lo = Math.floor(Math.min(0, ...all) / step) * step
  const hi = Math.max(lo + step, Math.ceil(Math.max(0, ...all) / step) * step)
  const pct = (v: number) => ((v - lo) / (hi - lo)) * 100
  const ticks: number[] = []
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v)
  const every = labelEvery(n)

  const bar = (v: number | null | undefined, left: number, color: string) => {
    if (v === null || v === undefined) return null
    const top = pct(Math.max(v, 0))
    const bottom = pct(Math.min(v, 0))
    return (
      <span
        className="absolute"
        style={{
          left: `${left}%`,
          width: `${width}%`,
          bottom: `${bottom}%`,
          height: `max(${top - bottom}%, ${v === 0 ? 0 : 1}px)`,
          background: color,
        }}
      />
    )
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="flex w-full gap-3">
        <div className={cn('relative w-9 shrink-0', PLOT_HEIGHT)} aria-hidden>
          {ticks.map((v) => (
            <span
              key={v}
              className="absolute right-0 translate-y-1/2 font-mono text-[10px] tabular-nums text-ink-faint"
              style={{ bottom: `${pct(v)}%` }}
            >
              {format(v)}
            </span>
          ))}
        </div>
        <div
          className={cn('relative flex-1', PLOT_HEIGHT)}
          onMouseLeave={() => setHover(null)}
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            const i = Math.floor(((e.clientX - box.left) / box.width) * n)
            setHover(Math.min(n - 1, Math.max(0, i)))
          }}
        >
          {ticks.map((v) => (
            <span
              key={v}
              aria-hidden
              className={cn('absolute inset-x-0 h-px', v === 0 ? 'bg-rule-strong' : 'bg-rule')}
              style={{ bottom: `${pct(v)}%` }}
            />
          ))}
          <div className="absolute inset-0 flex" aria-hidden>
            {days.map((day, i) => (
              <span key={day} className={cn('relative h-full flex-1 transition-opacity', hover !== null && hover !== i && 'opacity-40')}>
                {previous && bar(previous[i], start, PREVIOUS_FILL)}
                {bar(current[i], previous ? start + width : start, INK)}
              </span>
            ))}
          </div>
          {hover !== null && (
            <ChartTip left={((hover + 0.5) / n) * 100} top={8}>
              <span className="font-medium text-ink">{dateLabel(days[hover])}</span>
              <TipRow label={labels.current} value={current[hover] == null ? '—' : format(current[hover] as number)} color={INK} />
              {previous && (
                <TipRow
                  label={labels.previous}
                  value={previous[hover] == null ? '—' : format(previous[hover] as number)}
                  color={PREVIOUS_FILL}
                />
              )}
            </ChartTip>
          )}
        </div>
      </div>
      <div className="relative ml-12 h-4" aria-hidden>
        {days.map((day, i) =>
          i % every === 0 ? (
            <span
              key={day}
              className={cn(
                'absolute -translate-x-1/2 whitespace-nowrap font-mono text-[10px] text-ink-faint',
                // Past 45 days the labels sit too close on a phone: every other one.
                n > 45 && (i / every) % 2 === 1 && 'hidden sm:block',
              )}
              // Under the middle of its day's bars.
              style={{ left: `${((i + 0.5) / n) * 100}%` }}
            >
              {dateLabel(day)}
            </span>
          ) : null,
        )}
      </div>
    </div>
  )
}

/** A thin horizontal bar on a quiet track, for ranked lists: ink for the leader. */
export function RankBar({ value, max, highlight, className }: { value: number | null; max: number; highlight?: boolean; className?: string }) {
  const pct = value === null || max <= 0 ? 0 : Math.max(2, (value / max) * 100)
  return (
    <div className={cn('h-1.5 w-full overflow-hidden rounded-full bg-[#F1EDE5]', className)}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: highlight ? INK : QUIET_LINE }} />
    </div>
  )
}
