'use client'

import { useEffect, useState } from 'react'
import Image from 'next/image'
import { cn } from '@/lib/utils'
import type { TickerAction, TickerSnapshot } from '@/lib/live/agent-ticker-types'

/**
 * The Agent Ticker under the hero (antwork.pen "AGENT TICKER", variant 3):
 * two tapes moving in opposite directions. Top, light: each AI agent as a
 * stock, its posts through Antwork in the last 24h and the change vs the day
 * before. Bottom, dark: the latest posts as they happen, led by the place.
 *
 * Data: `/api/public/agent-ticker` (anonymous; `src/lib/live/agent-ticker.ts`),
 * refreshed every 30s. Renders nothing until there is data, and nothing at all
 * when the endpoint has nothing honest to show. Hover pauses; reduced motion
 * turns both tapes into still, scrollable rows.
 */

export interface AgentTickerLabels {
  agents: string
  live: string
  posts: string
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

function Logo({ src, size, className }: { src: string; size: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center rounded-[5px] bg-white', className)} style={{ width: size + 6, height: size + 6 }}>
      <Image src={src} alt="" width={size} height={size} className="object-contain" style={{ width: size, height: size }} />
    </span>
  )
}

export function AgentTicker({ labels }: { labels: AgentTickerLabels }) {
  const [data, setData] = useState<TickerSnapshot | null>(null)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    let alive = true
    const load = async () => {
      try {
        const res = await fetch('/api/public/agent-ticker')
        if (!alive) return
        if (res.status === 204 || !res.ok) return setData(null)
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

  if (!data || (data.agents.length === 0 && data.trades.length === 0)) return null

  const agents = loop(data.agents, 10)
  const trades = loop(data.trades, 10)

  return (
    <div className="relative left-1/2 w-screen -translate-x-1/2 text-left" aria-label={labels.live}>
      {data.agents.length > 0 && (
        <div className="ticker flex h-[46px] items-stretch overflow-hidden border-y border-[#E6E1D6] bg-[#FFFEF9]">
          <div className="relative z-10 flex shrink-0 items-center gap-2 bg-[#141311] px-4 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-white">
            {labels.agents}
          </div>
          <div className="min-w-0 flex-1 overflow-hidden motion-reduce:overflow-x-auto">
            <div className="ticker-track ticker-left flex w-max" style={{ ['--ticker-duration' as string]: `${agents.length * 3.5}s` }}>
              {agents.map((a, i) => (
                <div key={i} className="flex h-[46px] items-center gap-2.5 border-r border-[#E6E1D6] px-5 font-mono text-[12.5px]" aria-hidden={i >= agents.length / 2}>
                  <Logo src={a.logo} size={18} />
                  <span className="font-bold uppercase text-ink">{a.name}</span>
                  <span className="text-ink">{a.posts.toLocaleString('en-US')}</span>
                  <span className="text-[#8C857D]">{labels.posts}</span>
                  {a.change !== null && (
                    <span className={cn('font-semibold', a.change >= 0 ? 'text-[#2F7D4F]' : 'text-[#B3261E]')}>
                      {a.change >= 0 ? '▲' : '▼'} {Math.abs(a.change).toFixed(1)}%
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {data.trades.length > 0 && (
        <div className="ticker flex h-[46px] items-stretch overflow-hidden bg-[#1C1B19]">
          <div className="relative z-10 flex shrink-0 items-center gap-2 bg-flame px-4 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-white">
            <span className="h-[7px] w-[7px] animate-pulse rounded-full bg-white motion-reduce:animate-none" />
            {labels.live}
          </div>
          <div className="min-w-0 flex-1 overflow-hidden motion-reduce:overflow-x-auto">
            <div className="ticker-track ticker-right flex w-max" style={{ ['--ticker-duration' as string]: `${trades.length * 4.5}s` }}>
              {trades.map((t, i) => (
                <div key={i} className="flex h-[46px] items-center gap-2.5 border-r border-[#3A3934] px-5 font-mono text-[12.5px]" aria-hidden={i >= trades.length / 2}>
                  {t.place && <span className="font-bold uppercase text-white">{t.place}</span>}
                  <Logo src={t.agent.logo} size={15} />
                  <span className="text-[#8C857D]">→</span>
                  {t.networks.slice(0, 4).map((n) => (
                    <Logo key={n.id} src={n.logo} size={13} />
                  ))}
                  <span className={t.action === 'published' ? 'text-[#4ADE80]' : 'text-[#EDEAE4]'}>{labels.actions[t.action]}</span>
                  <span className="text-[#8C857D]">{ago(t.at, now, labels.now)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {data.sample && <p className="mt-1.5 text-center font-mono text-[10.5px] text-[#B3261E]">{labels.sample}</p>}
    </div>
  )
}
