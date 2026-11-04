'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import { LIVE_RANGES, type LiveRange, type PublishedByDay } from '@/lib/live/published-by-day-types'

/**
 * `/live`'s chart (antwork.pen "Page - /live"): posts AI agents published
 * through Antwork, one stacked column per day, one colour per network,
 * largest network at the bottom. Hovering a day fades the others and lists
 * that day per network. The range switch refetches
 * `/api/public/published-by-day`. Counts only, never content.
 */

export interface PublishedChartLabels {
  published: string
  today: string
  unavailable: string
  sample: string
  locale: string
}

const CHART_H = 360

function dayLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`))
}

export function PublishedChart({ initial, labels }: { initial: PublishedByDay | null; labels: PublishedChartLabels }) {
  const [data, setData] = useState<PublishedByDay | null>(initial)
  const [range, setRange] = useState<LiveRange>(initial?.range ?? 30)
  const [loading, setLoading] = useState(false)
  const [hover, setHover] = useState<number | null>(null)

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
    <div className="flex overflow-hidden rounded-[6px] border border-[#E6E1D6] bg-white">
      {LIVE_RANGES.map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => void pick(r)}
          className={cn('px-4 py-2 font-mono text-[12.5px]', r === range ? 'bg-ink text-white' : 'text-ink hover:bg-[#FAF7F1]')}
        >
          {r}d
        </button>
      ))}
    </div>
  )

  if (!data || data.total === 0) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex justify-end">{switcher}</div>
        <div className="flex h-[300px] items-center justify-center rounded-[8px] border border-[#E6E1D6] bg-white font-mono text-[12.5px] text-[#8C857D]">
          {labels.unavailable}
        </div>
      </div>
    )
  }

  const order = data.networks.map((n) => n.id)
  const dayTotal = (c: Record<string, number>) => order.reduce((a, id) => a + (c[id] ?? 0), 0)
  const max = Math.max(1, ...data.days.map((d) => dayTotal(d.counts)))
  const last = data.days.length - 1
  const ticks = new Set([0, Math.round(last / 4), Math.round(last / 2), Math.round((last * 3) / 4), last])
  const hovered = hover !== null ? data.days[hover] : null

  return (
    <div className={cn('flex flex-col gap-6 rounded-[8px] border border-[#E6E1D6] bg-white p-5 md:p-9 transition-opacity', loading && 'opacity-60')}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-end gap-3">
          <span className="font-ibm-plex text-[44px] font-light leading-none text-ink">{nf.format(data.total)}</span>
          <span className="pb-1 font-mono text-[12px] text-[#8C857D]">
            {labels.published} · {data.range}d
          </span>
          {data.sample && <span className="pb-1 font-mono text-[11px] text-[#B3261E]">{labels.sample}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex flex-wrap items-center gap-3.5">
            {data.networks.map((n) => (
              <span key={n.id} className="flex items-center gap-1.5" title={n.name}>
                <span className="h-[9px] w-[9px] rounded-[2px]" style={{ background: n.color }} />
                <Image src={n.logo} alt={n.name} width={15} height={15} className="h-[15px] w-[15px] object-contain" />
              </span>
            ))}
          </div>
          {switcher}
        </div>
      </div>

      <div className="relative" onMouseLeave={() => setHover(null)}>
        <div className="flex items-end gap-[3px] md:gap-[5px]" style={{ height: CHART_H }}>
          {data.days.map((d, i) => {
            const t = dayTotal(d.counts)
            return (
              <div
                key={d.date}
                onMouseEnter={() => setHover(i)}
                className="flex h-full flex-1 cursor-default flex-col justify-end"
                aria-label={`${dayLabel(d.date, labels.locale)}: ${t}`}
              >
                <div
                  className={cn('flex flex-col-reverse overflow-hidden rounded-[2px] transition-opacity', hover !== null && hover !== i && 'opacity-35')}
                  style={{ height: `${(t / max) * 100}%` }}
                >
                  {order.map((id) =>
                    d.counts[id] ? (
                      <div key={id} style={{ height: `${(d.counts[id] / t) * 100}%`, background: data.networks.find((n) => n.id === id)!.color }} />
                    ) : null,
                  )}
                </div>
              </div>
            )
          })}
        </div>

        {hovered && hover !== null && (
          <div
            className="pointer-events-none absolute top-4 z-10 w-[190px] rounded-[6px] border-[1.5px] border-ink bg-white p-3.5 shadow-[0_3px_0_0_#525252]"
            style={hover > data.days.length / 2 ? { right: `${((last - hover + 1) / data.days.length) * 100}%` } : { left: `${((hover + 1) / data.days.length) * 100}%` }}
          >
            <div className="mb-2 flex justify-between text-[12.5px] font-semibold text-ink">
              <span>{hover === last ? labels.today : dayLabel(hovered.date, labels.locale)}</span>
              <span className="font-mono">{nf.format(dayTotal(hovered.counts))}</span>
            </div>
            {data.networks.map((n) => (
              <div key={n.id} className="flex items-center gap-2 py-[2px]">
                <span className="h-2 w-2 rounded-[2px]" style={{ background: n.color }} />
                <Image src={n.logo} alt="" width={13} height={13} className="h-[13px] w-[13px] object-contain" />
                <span className="ml-auto font-mono text-[11.5px] text-ink">{hovered.counts[n.id] ?? 0}</span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 flex justify-between font-mono text-[10.5px] text-[#8C857D]">
          {data.days.map((d, i) =>
            ticks.has(i) ? <span key={d.date}>{i === last ? labels.today : dayLabel(d.date, labels.locale)}</span> : null,
          )}
        </div>
      </div>
    </div>
  )
}
