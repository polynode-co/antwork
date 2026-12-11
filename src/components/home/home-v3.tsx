'use client'

import React from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ChevronRight, Sparkle } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { getPlatformLogo } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import type { Pulse, PulseMetric } from '@/lib/home/insights'
import type { WeekDay } from '@/lib/home/week'
import type { ScheduledPost } from '@/types/database'
import { ReconnectBadge } from '@/components/posts/shared/reconnect-badge'
import { withPostOrigin, type PostOrigin } from '@/lib/posts/post-origin'

/** Up next opens a post's details, whose breadcrumb leads back to Home. */
const HOME_ORIGIN: PostOrigin = { page: 'home' }

/**
 * Home v3 ("WS · Home v3" / "Mobile — Home v3" in antwork.pen, 2026-11-11):
 * one calm centred column, PostHog's Home as the model. Sections are a quiet
 * label and their content, no cards.
 */

export function HomeSection({
  title,
  action,
  children,
}: {
  title: string
  action?: { label: string; href: string }
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="font-sans text-[13.5px] font-medium text-ink-soft">{title}</h2>
        {action && (
          <Link
            href={action.href as never}
            className="inline-flex items-center gap-1 font-sans text-[13px] text-ink-soft hover:text-ink"
          >
            {action.label}
            <ChevronRight className="w-3 h-3" aria-hidden />
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}

/** A small tile holding a platform's real logo, an icon, or the AI's mark. */
export function Tile({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'w-7 h-7 shrink-0 rounded-[6px] flex items-center justify-center bg-white border border-rule',
        className,
      )}
    >
      {children}
    </span>
  )
}

function PlatformTile({ platform }: { platform: string }) {
  const logo = getPlatformLogo(platform)
  return (
    <Tile>
      {logo ? <Image src={logo} alt="" width={15} height={15} className="w-[15px] h-[15px] object-contain" /> : null}
    </Tile>
  )
}

/**
 * The line under each glance number: earlier buckets grey, the most recent
 * third dark, ending in a dot, so "lately" reads at a glance.
 */
function Sparkline({ series, className }: { series: number[]; className?: string }) {
  const W = 150
  const H = 28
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
    <svg viewBox={`0 0 ${W} ${H}`} className={cn('w-full max-w-[150px] h-7 overflow-visible', className)} aria-hidden>
      <path d={d(pts.slice(0, cut + 1))} fill="none" stroke="#C9C3B8" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <path d={d(pts.slice(cut))} fill="none" className="stroke-ink" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r={3} className="fill-ink" />
    </svg>
  )
}

/** "+42%" for an amount, "+6" for a count; nothing when there is no earlier window to compare. */
function change(metric: PulseMetric, kind: 'percent' | 'count'): { text: string; up: boolean } | null {
  const diff = metric.value - metric.previous
  if (kind === 'count') return diff === 0 ? null : { text: `${diff > 0 ? '+' : ''}${diff}`, up: diff > 0 }
  if (metric.previous <= 0) return null
  const pct = Math.round((diff / metric.previous) * 100)
  return pct === 0 ? null : { text: `${pct > 0 ? '+' : ''}${pct}%`, up: pct > 0 }
}

export function Glance({ pulse, locale }: { pulse: Pulse; locale: string }) {
  const t = useTranslations('home.v3.glance')
  const num = new Intl.NumberFormat(locale)
  const rows: Array<{ key: string; metric: PulseMetric; kind: 'percent' | 'count' }> = [
    { key: 'views', metric: pulse.reached, kind: 'percent' },
    { key: 'engagements', metric: pulse.engagements, kind: 'percent' },
    { key: 'published', metric: pulse.posts, kind: 'count' },
    { key: 'daysPosted', metric: pulse.daysPosted, kind: 'count' },
  ]
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-x-6 md:gap-x-8 gap-y-6">
      {rows.map(({ key, metric, kind }) => {
        const c = change(metric, kind)
        return (
          <div key={key} className="flex flex-col gap-1.5 min-w-0">
            <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft truncate">
              <Sparkle className="w-[11px] h-[11px] shrink-0 text-ink-faint" aria-hidden />
              {t(key)}
            </span>
            <span className="flex items-end gap-2">
              <span className="font-ibm-plex text-[24px] font-light tracking-[-0.5px] leading-none text-ink tabular-nums">
                {num.format(metric.value)}
              </span>
              {c && (
                <span className={cn('font-mono text-[11px] leading-none pb-[2px]', c.up ? 'text-ok' : 'text-ink-muted')}>
                  {c.text}
                </span>
              )}
            </span>
            <Sparkline series={metric.series} />
          </div>
        )
      })}
    </div>
  )
}

/** The next scheduled posts across the week, soonest first. */
export function UpNext({
  week,
  base,
  locale,
  limit,
  reconnect,
}: {
  week: WeekDay[]
  base: string
  locale: string
  limit: number
  /** Ids of the posts whose account needs reconnecting: they get the red badge. */
  reconnect?: ReadonlySet<string>
}) {
  const t = useTranslations('home.v3.upNext')
  const posts: Array<{ post: ScheduledPost; today: boolean }> = []
  for (const day of week) {
    for (const post of day.posts) if (post.status === 'scheduled') posts.push({ post, today: day.isToday })
  }
  if (posts.length === 0) return <p className="font-sans text-[13.5px] text-ink-soft">{t('empty')}</p>
  const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' })
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' })
  return (
    <ul className="grid grid-cols-1 md:grid-cols-4 gap-x-6 gap-y-3.5">
      {posts.slice(0, limit).map(({ post, today }) => {
        const when = new Date(post.scheduledFor)
        const firstLine = (post.content?.text || '').split('\n').find((l) => l.trim()) || t('untitled')
        const label = `${today ? t('today') : weekday.format(when)} ${time.format(when)}`
        return (
          <li key={post.id} className="min-w-0">
            <Link
              href={withPostOrigin(`${base}/posts/${post.id}`, HOME_ORIGIN) as never}
              className="group flex md:items-start items-center gap-3 min-w-0"
            >
              <PlatformTile platform={post.platform ?? ''} />
              <span className="flex flex-1 md:flex-col md:gap-[3px] items-center md:items-start gap-3 min-w-0">
                <span className="flex-1 md:flex-none font-sans text-[14px] md:text-[13.5px] font-medium leading-[1.3] text-ink truncate md:line-clamp-2 md:whitespace-normal group-hover:underline underline-offset-2">
                  {firstLine}
                </span>
                <span className="shrink-0 flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft tabular-nums">
                  {label}
                  {reconnect?.has(post.id) && <ReconnectBadge />}
                </span>
              </span>
            </Link>
          </li>
        )
      })}
    </ul>
  )
}
