'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LIVE_RANGES, type LiveRange, type PublishedByDay } from '@/lib/live/published-by-day-types'

/**
 * `/live`'s figures and chart (antwork.pen "/live · Alt 2 · Top three networks
 * + other", 2026-11-07): a strip of four figures, then one stacked column per
 * day where only the three biggest networks get a colour and the rest share
 * one grey, so the bars stay readable with a dozen networks. A legend entry
 * shows only that network; hovering a day lists its split. The range switch
 * refetches `/api/public/published-by-day`. Counts only, never content.
 */

export interface PublishedChartLabels {
  published: string
  today: string
  unavailable: string
  sample: string
  locale: string
  todaySoFar: string
  lastDays: string
  vsPrevious: string
  perDay: string
  networks: string
  leads: string
  chartTitle: string
  others: string
  showAll: string
  hint: string
  rangeDays: string
}

const CHART_H = 340
/** The top three networks, then everything else. */
const TOP_COLORS = ['#FF6D1F', '#5B6B7A', '#C9A88E'] as const
const OTHER_COLOR = '#E5E0D8'
const OTHER = '__other'

function dayLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

function fill(template: string, values: Record<string, string | number>) {
  return template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''))
}

export function PublishedChart({ initial, labels }: { initial: PublishedByDay | null; labels: PublishedChartLabels }) {
  const [data, setData] = useState<PublishedByDay | null>(initial)
  const [range, setRange] = useState<LiveRange>(initial?.range ?? 30)
  const [loading, setLoading] = useState(false)
  const [hover, setHover] = useState<number | null>(null)
  const [only, setOnly] = useState<string | null>(null)

  // The page is ISR: a copy rendered without data (the build has no PostHog
  // key, or PostHog was down) would otherwise say "unavailable" until the next
  // regeneration. Ask once from the browser instead.
  useEffect(() => {
    if (initial && initial.total > 0) return
    let alive = true
    fetch(`/api/public/published-by-day?days=${initial?.range ?? 30}`)
      .then(async (res) => {
        if (alive && res.ok && res.status !== 204) setData((await res.json()) as PublishedByDay)
      })
      .catch(() => {
        // error-reporting: log-only — the chart keeps saying the figures are unavailable.
      })
    return () => {
      alive = false
    }
  }, [initial])

  const pick = async (next: LiveRange) => {
    if (next === range) return
    setRange(next)
    setHover(null)
    setLoading(true)
    try {
      const res = await fetch(`/api/public/published-by-day?days=${next}`)
      if (res.ok && res.status !== 204) setData((await res.json()) as PublishedByDay)
    } catch {
      // error-reporting: log-only — the chart keeps the range it had; the switch can be tried again.
    } finally {
      setLoading(false)
    }
  }

  const nf = new Intl.NumberFormat(labels.locale)
  const switcher = (
    <div className="inline-flex rounded-lg bg-[#F1EDE5] p-[3px]" role="group">
      {LIVE_RANGES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => void pick(r)}
          aria-pressed={r === range}
          className={cn(
            'cursor-pointer rounded-md px-3 py-1 text-[13px] font-medium transition-colors',
            r === range ? 'border border-[#E6E1D6] bg-white font-semibold text-ink' : 'border border-transparent text-ink-soft hover:text-ink',
          )}
        >
          {fill(labels.rangeDays, { days: r })}
        </button>
      ))}
    </div>
  )

  if (!data || data.total === 0) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex justify-end">{switcher}</div>
        <div className="flex h-[300px] items-center justify-center rounded-2xl border border-[#E6E1D6] bg-white text-[14px] text-[#8C857D]">
          {labels.unavailable}
        </div>
      </div>
    )
  }

  // Three named groups and "the rest", each with its colour, logo and total.
  const top = data.networks.slice(0, 3)
  const rest = data.networks.slice(3)
  const groups = [
    ...top.map((n, i) => ({ key: n.id, ids: [n.id], name: n.name, logo: n.logo, color: TOP_COLORS[i], total: n.total })),
    ...(rest.length
      ? [{ key: OTHER, ids: rest.map((n) => n.id), name: fill(labels.others, { count: rest.length }), logo: '', color: OTHER_COLOR, total: rest.reduce((a, n) => a + n.total, 0) }]
      : []),
  ]
  const shown = only ? groups.filter((g) => g.key === only) : groups
  const groupCount = (counts: Record<string, number>, ids: string[]) => ids.reduce((a, id) => a + (counts[id] ?? 0), 0)
  const dayTotal = (counts: Record<string, number>) => shown.reduce((a, g) => a + groupCount(counts, g.ids), 0)
  const max = Math.max(1, ...data.days.map((d) => dayTotal(d.counts)))
  const last = data.days.length - 1
  const ticks = new Set([0, Math.round(last / 4), Math.round(last / 2), Math.round((last * 3) / 4), last])
  const hovered = hover !== null ? data.days[hover] : null

  const today = data.days[last] ? groups.reduce((a, g) => a + groupCount(data.days[last].counts, g.ids), 0) : 0
  const change = data.previousTotal > 0 ? (data.total - data.previousTotal) / data.previousTotal : null
  const leader = data.networks[0]
  const stats: Array<{ label: string; value: string; note: string; tone?: 'up' | 'down' }> = [
    { label: labels.today, value: nf.format(today), note: labels.todaySoFar },
    {
      label: fill(labels.lastDays, { days: data.range }),
      value: nf.format(data.total),
      note: change === null ? labels.published : fill(labels.vsPrevious, { change: `${change >= 0 ? '+' : ''}${Math.round(change * 100)}%`, days: data.range }),
      tone: change === null ? undefined : change >= 0 ? 'up' : 'down',
    },
    { label: labels.perDay, value: nf.format(Math.round(data.total / data.days.length)), note: fill(labels.lastDays, { days: data.range }) },
    {
      label: labels.networks,
      value: nf.format(data.networks.length),
      note: leader ? fill(labels.leads, { network: leader.name, share: Math.round((leader.total / data.total) * 100) }) : '',
    },
  ]

  return (
    <div className={cn('flex flex-col gap-5 transition-opacity', loading && 'opacity-60')}>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col gap-1.5 rounded-2xl border border-[#E6E1D6] bg-white p-5">
            <span className="text-[13px] text-ink-soft">{s.label}</span>
            <span className="text-[30px] font-semibold leading-none tabular-nums text-ink md:text-[32px]">{s.value}</span>
            <span
              className={cn(
                'flex items-center gap-1 text-[12.5px]',
                s.tone === 'up' ? 'font-semibold text-[#2F7D4F]' : s.tone === 'down' ? 'font-semibold text-[#B3261E]' : 'text-[#8C857D]',
              )}
            >
              {s.tone === 'up' && <ArrowUpRight size={13} aria-hidden />}
              {s.tone === 'down' && <ArrowDownRight size={13} aria-hidden />}
              {s.note}
            </span>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-5 rounded-2xl border border-[#E6E1D6] bg-white p-5 md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold text-ink">{labels.chartTitle}</h2>
          <div className="flex items-center gap-3">
            {data.sample && <span className="text-[12px] font-medium text-[#B3261E]">{labels.sample}</span>}
            {switcher}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {groups.map((g) => {
            const on = only === g.key
            return (
              <button
                key={g.key}
                type="button"
                onClick={() => setOnly(on ? null : g.key)}
                aria-pressed={on}
                title={g.key === OTHER ? rest.map((n) => n.name).join(', ') : undefined}
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-[13px] transition-colors',
                  on ? 'border-ink bg-[#FAF7F1]' : 'border-[#E6E1D6] hover:border-[#D8D3C9]',
                  only && !on && 'opacity-50',
                )}
              >
                <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: g.color }} />
                {g.logo && <Image src={g.logo} alt="" width={14} height={14} className="h-3.5 w-3.5 object-contain" />}
                <span className="font-medium text-ink">{g.name}</span>
                <span className="font-semibold tabular-nums text-ink-soft">{nf.format(g.total)}</span>
              </button>
            )
          })}
          {only && (
            <button type="button" onClick={() => setOnly(null)} className="cursor-pointer px-2 text-[13px] font-semibold text-[#C2410C]">
              {labels.showAll}
            </button>
          )}
        </div>

        <div className="relative" onMouseLeave={() => setHover(null)}>
          <div className="flex items-end gap-[3px] md:gap-[5px]" style={{ height: CHART_H }}>
            {data.days.map((d, i) => {
              const t = dayTotal(d.counts)
              return (
                <div
                  key={d.date}
                  onMouseEnter={() => setHover(i)}
                  className="flex h-full flex-1 cursor-pointer flex-col justify-end"
                  aria-label={`${dayLabel(d.date, labels.locale)}: ${t}`}
                >
                  {t === 0 ? (
                    <div className="h-[3px] rounded-sm bg-[#EDE8DF]" />
                  ) : (
                    <div
                      className={cn('flex flex-col-reverse gap-[2px] transition-opacity', hover !== null && hover !== i && 'opacity-35')}
                      style={{ height: `${(t / max) * 100}%` }}
                    >
                      {shown.map((g, k) => {
                        const c = groupCount(d.counts, g.ids)
                        return c ? (
                          <div
                            key={g.key}
                            className={cn(k === shown.length - 1 || shown.slice(k + 1).every((x) => !groupCount(d.counts, x.ids)) ? 'rounded-t-[3px]' : '')}
                            style={{ height: `${(c / t) * 100}%`, background: g.color }}
                          />
                        ) : null
                      })}
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {hovered && hover !== null && (
            <div
              className="pointer-events-none absolute top-2 z-10 w-[230px] rounded-xl border border-[#E6E1D6] bg-white p-3.5 shadow-md"
              style={hover > data.days.length / 2 ? { right: `${((last - hover + 1) / data.days.length) * 100}%` } : { left: `${((hover + 1) / data.days.length) * 100}%` }}
            >
              <div className="mb-2 flex justify-between text-[13px] font-semibold text-ink">
                <span>{hover === last ? labels.today : dayLabel(hovered.date, labels.locale)}</span>
                <span className="tabular-nums">{nf.format(dayTotal(hovered.counts))}</span>
              </div>
              {shown.map((g) => (
                <div key={g.key} className="flex items-center gap-2 py-[2px] text-[12px]">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: g.color }} />
                  <span className="text-ink-soft">{g.name}</span>
                  <span className="ml-auto font-semibold tabular-nums text-ink">{nf.format(groupCount(hovered.counts, g.ids))}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-3 flex justify-between text-[12px] text-[#8C857D]">
            {data.days.map((d, i) =>
              ticks.has(i) ? <span key={d.date}>{i === last ? labels.today : dayLabel(d.date, labels.locale)}</span> : null,
            )}
          </div>
        </div>

        <p className="text-[12px] text-[#8C857D]">{labels.hint}</p>
      </div>
    </div>
  )
}
