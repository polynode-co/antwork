'use client'

import * as React from 'react'
import { cn } from '@/lib/utils'

/**
 * The analytics charts, drawn as plain SVG and HTML (design C, 2026-11-07).
 *
 * Every chart takes nullable values: a null is a day nothing was measured, so
 * a line breaks there and a bar is left out, never drawn as zero.
 */

/** Series colours, assigned per account in a fixed order and never by rank. */
export const SERIES_COLORS = ['#FF6D1F', '#1A1A1A', '#C9A88E', '#7E9CC4', '#6FA287', '#B98BB0', '#D9B44A', '#8C857D'] as const

export const FLAME = '#FF6D1F'
export const PREVIOUS_LINE = '#C9C2B6'
export const QUIET_FILL = '#F3C9AE'

type Values = readonly (number | null)[]

/** A tooltip pinned at `left`% of its relative parent, flipped near the right edge. */
export function ChartTip({ left, top = 0, children }: { left: number; top?: number; children: React.ReactNode }) {
  return (
    <div
      className={cn(
        'pointer-events-none absolute z-20 flex min-w-[120px] max-w-[260px] flex-col gap-1 rounded-lg border border-rule bg-white px-3 py-2 font-sans text-[12px] shadow-md',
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
        {color && <span className="h-2 w-2 shrink-0 rounded-sm" style={{ background: color }} />}
        <span className="truncate">{label}</span>
      </span>
      <span className="shrink-0 font-semibold tabular-nums text-ink">{value}</span>
    </span>
  )
}

/** The index under the pointer, for a chart of `n` evenly spaced points. */
function indexAt(e: React.MouseEvent<HTMLElement>, n: number): number {
  const box = e.currentTarget.getBoundingClientRect()
  const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
  return Math.round(f * (n - 1))
}

const VIEW_W = 1000

function extent(lists: Values[]): [number, number] | null {
  const all = lists.flatMap((l) => l.filter((v): v is number => v !== null))
  if (!all.length) return null
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (lo === hi) {
    lo -= 1
    hi += 1
  }
  const pad = (hi - lo) * 0.08
  return [lo - pad, hi + pad]
}

/** One SVG path per unbroken run of measured values. */
function segments(values: Values, length: number, h: number, [lo, hi]: [number, number]): string[] {
  const x = (i: number) => (length <= 1 ? VIEW_W / 2 : (i / (length - 1)) * VIEW_W)
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h
  const runs: string[] = []
  let run: string[] = []
  values.forEach((v, i) => {
    if (v === null) {
      if (run.length) runs.push(run.join(' '))
      run = []
      return
    }
    run.push(`${run.length ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`)
  })
  if (run.length) runs.push(run.join(' '))
  return runs
}

function areaOf(path: string, h: number): string {
  const xs = [...path.matchAll(/[ML]([\d.]+) /g)].map((m) => m[1])
  if (!xs.length) return ''
  return `${path} L${xs[xs.length - 1]} ${h} L${xs[0]} ${h} Z`
}

/** A small trend line with a soft fill, no axes. */
export function Sparkline({
  values,
  color = FLAME,
  height = 44,
  className,
  labels,
  format,
}: {
  values: Values
  color?: string
  height?: number
  className?: string
  /** One label per value (a date); with `format`, hovering shows the value. */
  labels?: readonly string[]
  format?: (v: number | null) => string
}) {
  const id = React.useId()
  const [hover, setHover] = React.useState<number | null>(null)
  const range = extent([values])
  if (!range) return <div className={cn('w-full', className)} style={{ height }} aria-hidden />
  const runs = segments(values, values.length, height, range)
  const n = values.length
  const interactive = Boolean(labels && format) && n > 1
  const left = (i: number) => (i / (n - 1)) * 100
  const v = hover !== null ? values[hover] : null
  const svg = (
    <svg
      viewBox={`0 0 ${VIEW_W} ${height}`}
      preserveAspectRatio="none"
      className={cn('block w-full overflow-visible', className)}
      style={{ height }}
      aria-hidden
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.18} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {runs.map((d, i) => (
        <path key={`a${i}`} d={areaOf(d, height)} fill={`url(#${id})`} />
      ))}
      {runs.map((d, i) => (
        <path
          key={`l${i}`}
          d={d}
          fill="none"
          stroke={color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
  if (!interactive) return svg
  return (
    <div className="relative w-full cursor-pointer" onMouseMove={(e) => setHover(indexAt(e, n))} onMouseLeave={() => setHover(null)}>
      {svg}
      {hover !== null && (
        <>
          <div className="pointer-events-none absolute inset-y-0 w-px bg-ink/20" style={{ left: `${left(hover)}%` }} />
          {v !== null && range && (
            <span
              className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white"
              style={{ left: `${left(hover)}%`, top: height - ((v - range[0]) / (range[1] - range[0])) * height, background: color }}
            />
          )}
          <ChartTip left={left(hover)} top={-36}>
            <TipRow label={labels?.[hover] ?? ''} value={format?.(v ?? null)} />
          </ChartTip>
        </>
      )}
    </div>
  )
}

/**
 * The page's main chart: this window as a filled line, the window before as a
 * thin grey line on the same days, a crosshair and tooltip on hover.
 */
export function LineChart({
  current,
  previous,
  days,
  format,
  dateLabel,
  height = 240,
  emptyText,
  labels,
}: {
  current: Values
  previous?: Values
  days: readonly string[]
  format: (v: number | null) => string
  dateLabel: (day: string) => string
  height?: number
  emptyText: string
  labels: { current: string; previous: string }
}) {
  const id = React.useId()
  const [hover, setHover] = React.useState<number | null>(null)
  const range = extent(previous ? [current, previous] : [current])
  const n = current.length

  if (!range || n === 0) {
    return (
      <div className="flex items-center justify-center rounded-lg bg-band font-sans text-[13px] text-ink-soft" style={{ height }}>
        {emptyText}
      </div>
    )
  }

  const runs = segments(current, n, height, range)
  const prevRuns = previous ? segments(previous.slice(-n), Math.min(n, previous.length), height, range) : []
  const ticks = [range[1], range[0] + ((range[1] - range[0]) * 2) / 3, range[0] + (range[1] - range[0]) / 3, range[0]]
  const xTicks = n <= 1 ? [0] : [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * (n - 1)))
  const onMove = (e: React.MouseEvent<HTMLDivElement>) => setHover(indexAt(e, n))
  const left = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100)

  return (
    <div className="flex w-full gap-3">
      <div className="flex w-12 shrink-0 flex-col justify-between text-right font-sans text-[11px] tabular-nums text-ink-faint" style={{ height }}>
        {ticks.map((v, i) => (
          <span key={i} className="-translate-y-1/2 first:translate-y-0 last:translate-y-0">
            {format(Math.round(v))}
          </span>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="relative w-full cursor-pointer" style={{ height }} onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${VIEW_W} ${height}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={FLAME} stopOpacity={0.2} />
                <stop offset="100%" stopColor={FLAME} stopOpacity={0} />
              </linearGradient>
            </defs>
            {[1, 2].map((k) => (
              <line key={k} x1={0} x2={VIEW_W} y1={(height * k) / 3} y2={(height * k) / 3} stroke="#EDE8DF" vectorEffect="non-scaling-stroke" />
            ))}
            {prevRuns.map((d, i) => (
              <path key={`p${i}`} d={d} fill="none" stroke={PREVIOUS_LINE} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
            ))}
            {runs.map((d, i) => (
              <path key={`a${i}`} d={areaOf(d, height)} fill={`url(#${id})`} />
            ))}
            {runs.map((d, i) => (
              <path
                key={`l${i}`}
                d={d}
                fill="none"
                stroke={FLAME}
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}
          </svg>
          {hover !== null && (
            <>
              <div className="pointer-events-none absolute inset-y-0 w-px bg-ink/20" style={{ left: `${left(hover)}%` }} />
              <div
                className={cn(
                  'pointer-events-none absolute top-2 z-10 flex min-w-[140px] flex-col gap-1 rounded-lg border border-rule bg-white px-3 py-2 font-sans text-[12px] shadow-sm',
                  left(hover) > 70 ? '-translate-x-[calc(100%+10px)]' : 'translate-x-[10px]',
                )}
                style={{ left: `${left(hover)}%` }}
              >
                <span className="text-ink-soft">{dateLabel(days[hover] ?? '')}</span>
                <span className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-ink-soft">
                    <span className="h-2 w-2 rounded-sm" style={{ background: FLAME }} />
                    {labels.current}
                  </span>
                  <span className="font-semibold tabular-nums text-ink">{format(current[hover] ?? null)}</span>
                </span>
                {previous && (
                  <span className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-1.5 text-ink-soft">
                      <span className="h-2 w-2 rounded-sm" style={{ background: PREVIOUS_LINE }} />
                      {labels.previous}
                    </span>
                    <span className="font-semibold tabular-nums text-ink">
                      {format(previous.slice(-n)[hover] ?? null)}
                    </span>
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        <div className="relative h-4 w-full font-sans text-[12px] text-ink-faint">
          {xTicks.map((i, k) => (
            <span
              key={k}
              className={cn('absolute whitespace-nowrap', k === 0 ? '' : k === xTicks.length - 1 ? '-translate-x-full' : '-translate-x-1/2')}
              style={{ left: `${left(i)}%` }}
            >
              {dateLabel(days[i] ?? '')}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface DonutPart {
  id: string
  label: string
  value: number
  color: string
}

/** A ring, one arc per part, with a 2px gap between arcs. */
export function Donut({
  parts,
  size = 140,
  hovered,
  onHover,
  children,
}: {
  parts: DonutPart[]
  size?: number
  /** The part under the pointer, here or in the legend beside it; the rest dim. */
  hovered?: string | null
  onHover?: (id: string | null) => void
  children?: React.ReactNode
}) {
  const total = parts.reduce((s, p) => s + p.value, 0)
  const r = 40
  const c = 2 * Math.PI * r
  let offset = 0
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden>
        <circle cx={50} cy={50} r={r} fill="none" stroke="#F1EDE5" strokeWidth={14} />
        {total > 0 &&
          parts.map((p) => {
            const len = (p.value / total) * c
            const gap = parts.length > 1 ? Math.min(1.2, len / 2) : 0
            const el = (
              <circle
                key={p.id}
                cx={50}
                cy={50}
                r={r}
                fill="none"
                stroke={p.color}
                strokeWidth={14}
                strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                strokeDashoffset={-offset}
                opacity={hovered && hovered !== p.id ? 0.25 : 1}
                className="cursor-pointer transition-opacity"
                onMouseEnter={() => onHover?.(p.id)}
                onMouseLeave={() => onHover?.(null)}
              />
            )
            offset += len
            return el
          })}
      </svg>
      {children && <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">{children}</div>}
    </div>
  )
}

export interface StackColumn {
  label: string
  /** Fewer days than the others (the window's first week): drawn lighter. */
  partial?: boolean
  parts: Array<{ id: string; value: number | null }>
  /** The tooltip's heading, e.g. "Oct 11 – Oct 17". */
  title: string
}

/** Vertical bars, each a stack of parts coloured per entity. */
export function StackedBars({
  columns,
  colorOf,
  nameOf,
  format,
  totalLabel,
  height = 170,
}: {
  columns: StackColumn[]
  colorOf: (id: string) => string
  nameOf: (id: string) => React.ReactNode
  format: (v: number | null) => string
  totalLabel: string
  height?: number
}) {
  const [hover, setHover] = React.useState<number | null>(null)
  const totals = columns.map((c) => c.parts.reduce((s, p) => s + (p.value ?? 0), 0))
  const max = Math.max(1, ...totals)
  const left = (i: number) => ((i + 0.5) / columns.length) * 100
  const col = hover !== null ? columns[hover] : null
  return (
    <div className="flex w-full flex-col gap-2">
      <div className="relative flex w-full items-end gap-2" style={{ height }} onMouseLeave={() => setHover(null)}>
        {col && hover !== null && (
          <ChartTip left={left(hover)}>
            <span className="text-ink-soft">{col.title}</span>
            {col.parts
              .filter((p) => p.value !== null)
              .map((p) => (
                <TipRow key={p.id} label={nameOf(p.id)} value={format(p.value)} color={colorOf(p.id)} />
              ))}
            <span className="mt-0.5 border-t border-rule pt-1">
              <TipRow label={totalLabel} value={format(totals[hover])} />
            </span>
          </ChartTip>
        )}
        {columns.map((col, i) => (
          <div
            key={i}
            onMouseEnter={() => setHover(i)}
            className={cn(
              'flex h-full min-w-0 flex-1 cursor-pointer flex-col justify-end gap-[2px] transition-opacity',
              col.partial && 'opacity-45',
              hover !== null && hover !== i && 'opacity-35',
            )}
          >
            {[...col.parts]
              .reverse()
              .filter((p) => (p.value ?? 0) > 0)
              .map((p, k, arr) => (
                <div
                  key={p.id}
                  className={cn('w-full', k === 0 && 'rounded-t-[3px]', k === arr.length - 1 && 'rounded-b-none')}
                  style={{ height: `${((p.value as number) / max) * 100}%`, background: colorOf(p.id) }}
                />
              ))}
          </div>
        ))}
      </div>
      <div className="flex w-full gap-2 font-sans text-[11px] text-ink-faint">
        {columns.map((col, i) => (
          <span key={i} className="min-w-0 flex-1 truncate text-center">
            {col.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** A horizontal bar on a quiet track, for ranked lists. */
export function RankBar({ value, max, highlight, className }: { value: number | null; max: number; highlight?: boolean; className?: string }) {
  const pct = value === null || max <= 0 ? 0 : Math.max(2, (value / max) * 100)
  return (
    <div className={cn('h-2.5 w-full overflow-hidden rounded-full bg-[#F1EDE5]', className)}>
      <div className="h-full rounded-full" style={{ width: `${pct}%`, background: highlight ? FLAME : QUIET_FILL }} />
    </div>
  )
}
