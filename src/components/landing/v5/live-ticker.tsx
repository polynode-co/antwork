'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import type { TickerAction, TickerSnapshot } from '@/lib/live/agent-ticker-types'

/**
 * The live ticker, a dark bar at the very top of the landing (above the sticky
 * header, so it scrolls away and the header takes over). Each item is a real
 * post an AI agent just sent through Antwork, led by the place: agent logo →
 * network logos, the action, how long ago. antwork.pen "AGENT TICKER",
 * variant 3's live tape.
 *
 * Data: `/api/public/agent-ticker` (anonymous; `src/lib/live/agent-ticker.ts`),
 * first rendered on the server with the page, then refreshed every 30s.
 * Renders nothing when there is nothing honest to show. Hover pauses; reduced motion
 * makes it a still, scrollable row.
 */

export interface LiveTickerLabels {
  live: string
  actions: Record<TickerAction, string>
  now: string
  sample: string
}

const REFRESH_MS = 30_000

function ago(iso: string, now: number, nowLabel: string): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000))
  if (s < 15) return nowLabel
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m`
  return `${Math.floor(s / 3600)}h`
}

/** Enough copies that one half of the track is wider than any screen, then doubled for a seamless loop. */
function loop<T>(items: T[], min: number): T[] {
  if (items.length === 0) return []
  const half: T[] = []
  while (half.length < min) half.push(...items)
  return [...half, ...half]
}

function Logo({ src, size }: { src: string; size: number }) {
  return (
    <span className="flex shrink-0 items-center justify-center rounded-[4px] bg-white" style={{ width: size + 6, height: size + 6 }}>
      <Image src={src} alt="" width={size} height={size} className="object-contain" style={{ width: size, height: size }} />
    </span>
  )
}

export function LiveTicker({ labels, initial }: { labels: LiveTickerLabels; initial: TickerSnapshot | null }) {
  // Server-rendered with the page (ISR), so the bar is in the first paint and
  // the header does not jump when the client's first refresh lands.
  const [data, setData] = useState<TickerSnapshot | null>(initial)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await fetch('/api/public/agent-ticker')
        if (!alive) return
        // Nothing new to show: keep what is on screen rather than collapse the bar mid-visit.
        if (res.status === 204 || !res.ok) return
        setData((await res.json()) as TickerSnapshot)
        setNow(Date.now())
      } catch {
        // error-reporting: log-only — a decorative widget; on a network blip it keeps the last snapshot.
      }
    }
    void load()
    const id = setInterval(load, REFRESH_MS)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  if (!data || data.trades.length === 0) return null
  const trades = loop(data.trades, 10)

  return (
    <div className="ticker flex h-[38px] items-stretch overflow-hidden bg-[#1C1B19]" aria-label={labels.live}>
      {/* The label opens /live: the same posts, counted per day and network. */}
      <Link
        href="/live"
        className="relative z-10 flex shrink-0 items-center gap-2 bg-flame px-3.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.14em] text-white hover:bg-[#E85F14]"
      >
        <span className="h-[6px] w-[6px] animate-pulse rounded-full bg-white motion-reduce:animate-none" />
        {data.sample ? labels.sample : labels.live}
      </Link>
      <div className="min-w-0 flex-1 overflow-hidden motion-reduce:overflow-x-auto">
        <div className="ticker-track ticker-right flex w-max" style={{ ['--ticker-duration' as string]: `${trades.length * 4.5}s` }}>
          {trades.map((t, i) => (
            <div key={i} className="flex h-[38px] items-center gap-2 border-r border-[#3A3934] px-[18px] font-mono text-[12px]" aria-hidden={i >= trades.length / 2}>
              {t.place && <span className="font-bold uppercase text-white">{t.place}</span>}
              <Logo src={t.agent.logo} size={14} />
              <span className="text-[#8C857D]">→</span>
              {t.networks.slice(0, 4).map((n) => (
                <Logo key={n.id} src={n.logo} size={12} />
              ))}
              <span className={cn(t.action === 'published' ? 'text-[#4ADE80]' : 'text-[#EDEAE4]')}>{labels.actions[t.action]}</span>
              <span className="text-[#8C857D]">{ago(t.at, now, labels.now)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
