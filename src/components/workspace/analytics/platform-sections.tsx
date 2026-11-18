'use client'

import * as React from 'react'
import { ArrowUpRight, Check, CircleDashed, EyeOff, Info, ListOrdered, Minus, RefreshCw, Sparkle, Sparkles, Unplug, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { BOX, SectionHead } from './analytics-cards'
import { ChartTip, INK, PREVIOUS_FILL, RankBar, Sparkline, TipRow } from './charts'
import { DASH, PlatformLogo } from './analytics-ui'

/**
 * The pieces every per-network analytics view is built from (antwork.pen,
 * 2026-11-12): tiles, the key-metric block, per-post bars, the grouped
 * tables, the "not reported" strip and the "what this network reports"
 * panel. Presentational only: `account-analytics.tsx` decides what goes in.
 */

/** A muted mono label in capitals, the design's section kicker. */
export function Kicker({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn('font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted', className)}>{children}</span>
}

export interface ChangeBadge {
  text: string
  up: boolean
}

export interface TileModel {
  id: string
  label: string
  value: string
  /** No number: drawn faint (a dash, "Not shared"). */
  muted: boolean
  change: ChangeBadge | null
  spark: (number | null)[]
  caption: string
  /** Set when the tile has a daily series: clicking it charts that number below. */
  onSelect?: () => void
  /** The tile the chart below is drawing. */
  selected?: boolean
}

function Change({ change, className }: { change: ChangeBadge | null; className?: string }) {
  if (!change) return null
  return <span className={cn('font-mono text-[11px] leading-none', change.up ? 'text-ok' : 'text-danger', className)}>{change.text}</span>
}

/**
 * One metric tile: label, light number with its change, a sparkline where
 * the day series exists, and what the number counts.
 */
export function Tile({
  tile,
  spark = true,
  icon: Icon = Sparkle,
  keyBadge,
  big,
  className,
}: {
  tile: TileModel
  spark?: boolean
  icon?: LucideIcon
  /** "KEY METRIC", beside the label. */
  keyBadge?: string
  big?: boolean
  className?: string
}) {
  const unsupported = tile.muted && Icon === Sparkle
  const Glyph = unsupported ? CircleDashed : Icon
  // A tile with a daily series is a tab, as on the All accounts tab: a click
  // charts it below, a second click goes back to the network's own chart.
  const Box = tile.onSelect ? 'button' : 'div'
  return (
    <Box
      {...(tile.onSelect
        ? { type: 'button' as const, onClick: tile.onSelect, 'aria-pressed': !!tile.selected }
        : {})}
      className={cn(
        'relative flex min-w-0 flex-col gap-2 overflow-hidden px-4 py-4 text-left md:px-5',
        tile.onSelect && 'cursor-pointer transition-colors hover:bg-band/60',
        className,
      )}
    >
      {tile.selected && <span className="absolute inset-x-0 top-0 h-[2px] bg-ink" aria-hidden />}
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className={cn('flex min-w-0 items-center gap-1.5 truncate font-sans text-[12.5px]', keyBadge ? 'text-ink' : 'text-ink-soft')}>
          <Glyph className="h-[11px] w-[11px] shrink-0 text-ink-faint" aria-hidden />
          <span className="truncate">{tile.label}</span>
        </span>
        {keyBadge && (
          <span className="shrink-0 rounded-[3px] border border-rule bg-band px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
            {keyBadge}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-2">
        <span className="flex shrink-0 items-end gap-2">
          <span
            className={cn(
              'font-ibm-plex font-light leading-none tracking-[-0.5px] tabular-nums',
              big ? 'text-[30px] md:text-[34px]' : 'text-[24px] md:text-[26px]',
              tile.muted ? 'text-ink-faint' : 'text-ink',
            )}
          >
            {tile.value}
          </span>
          <Change change={tile.change} className="pb-[2px]" />
        </span>
        {/* No line under a number the network does not report: a dash
            beside a trend would read as data. The box shrinks, so the line
            never runs into the next tile. */}
        {spark && !tile.muted && (
          <span className="block w-full max-w-[150px]">
            <Sparkline values={tile.spark} />
          </span>
        )}
      </span>
      {tile.caption && <span className="font-sans text-[12px] leading-[1.4] text-ink-muted">{tile.caption}</span>}
    </Box>
  )
}

/** Tiles in a ruled grid: `cols` on a wide screen, two on a phone. */
export function TileGrid({
  tiles,
  cols,
  spark,
  first,
  className,
}: {
  tiles: TileModel[]
  cols: 4 | 5 | 6
  spark?: boolean
  /** A wider first cell (the key metric), rendered before the tiles. */
  first?: React.ReactNode
  className?: string
}) {
  const grid = cols === 4 ? 'lg:grid-cols-4' : cols === 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-6'
  return (
    <div className={cn('grid grid-cols-2 [&>*]:border-b [&>*]:border-r [&>*]:border-rule', grid, className)}>
      {first}
      {tiles.map((tile) => (
        <Tile key={tile.id} tile={tile} spark={spark} />
      ))}
    </div>
  )
}

/**
 * The number this network is judged by, kept short: label with a "Key metric"
 * tag (the why sits behind the info mark), the number and its change, the
 * window before, and the network's ranking order as one quiet line.
 */
export function HeroBlock({
  platform,
  kicker,
  label,
  value,
  muted,
  change,
  before,
  explain,
  ranksTitle,
  chips,
}: {
  platform: string
  kicker: string
  label: string
  value: string
  muted: boolean
  change: ChangeBadge | null
  before: string
  explain: string
  ranksTitle: string
  chips: string[]
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 border-b border-rule px-5 py-4 lg:border-b-0 lg:border-r">
      <span className="flex min-w-0 items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <PlatformLogo platform={platform} size={13} />
          <span className="truncate font-sans text-[13.5px] font-medium text-ink">{label}</span>
          <span title={explain} className="shrink-0 cursor-help text-ink-faint hover:text-ink">
            <Info className="h-3.5 w-3.5" aria-hidden />
            <span className="sr-only">{explain}</span>
          </span>
        </span>
        <span className="shrink-0 rounded-[3px] border border-rule bg-band px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-ink-muted">
          {kicker}
        </span>
      </span>
      <span className="flex items-end gap-2.5">
        <span className={cn('font-ibm-plex text-[40px] font-light leading-none tracking-[-1px] tabular-nums', muted ? 'text-ink-faint' : 'text-ink')}>
          {value}
        </span>
        <Change change={change} className="pb-1" />
      </span>
      <span className="font-sans text-[12px] text-ink-muted">{before}</span>
      {chips.length > 0 && (
        <p title={ranksTitle} className="mt-auto flex min-w-0 items-center gap-1.5 pt-1 font-mono text-[10.5px] text-ink-muted">
          <ListOrdered className="h-3 w-3 shrink-0 text-ink-faint" aria-hidden />
          <span className="sr-only">{ranksTitle}: </span>
          <span className="truncate">
            {chips.map((chip, i) => (
              <React.Fragment key={chip}>
                {i > 0 && <span className="text-ink-faint"> › </span>}
                <span className={i === 0 ? 'text-ink' : undefined}>{chip}</span>
              </React.Fragment>
            ))}
          </span>
        </p>
      )}
    </div>
  )
}

/** A chart's title row inside a panel, with its legend on the right. */
export function ChartHead({ title, note, legend }: { title: string; note?: string; legend?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h2 className="font-sans text-[14px] font-medium text-ink">{title}</h2>
        {note && <span className="font-sans text-[13px] text-ink-muted">{note}</span>}
      </div>
      {legend && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-sans text-[12px] text-ink-soft">{legend}</div>}
    </div>
  )
}

export function LegendItem({ color, label, value }: { color: string; label: string; value?: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className="h-2 w-2 rounded-[2px]" style={{ background: color }} aria-hidden />
      {label}
      {value !== undefined && <span className="font-mono text-[11.5px] text-ink">{value}</span>}
    </span>
  )
}

/** Stack colours for per-post bars: the leading segment ink. */
export const SEGMENT_COLORS = [INK, '#8C857D', PREVIOUS_FILL] as const
const QUIET_BAR = '#C9C3B8'

export interface PostBar {
  id: string
  title: string
  date: string
  /** Index-aligned with the segments; null where not measured. */
  values: (number | null)[]
}

/**
 * One column per post, stacked by segment, the total on top (X's engagement
 * per post, TikTok's views by video). With a single segment the leader is ink
 * and the rest grey, as the design draws it.
 */
export function PostColumns({
  bars,
  segments,
  format,
  onOpen,
  height = 170,
}: {
  bars: PostBar[]
  segments: string[]
  format: (v: number) => string
  onOpen?: (id: string) => void
  height?: number
}) {
  const [hover, setHover] = React.useState<number | null>(null)
  const totals = bars.map((b) => (b.values.some((v) => v !== null) ? b.values.reduce<number>((s, v) => s + (v ?? 0), 0) : null))
  const max = Math.max(0, ...totals.map((v) => v ?? 0))
  const single = segments.length === 1
  const leader = single ? totals.indexOf(max) : -1
  return (
    <div className="relative flex w-full flex-col gap-2" onMouseLeave={() => setHover(null)}>
      {hover !== null && bars[hover] && (
        <ChartTip left={((hover + 0.5) / bars.length) * 100} top={8}>
          <span className="line-clamp-2 font-medium text-ink">{bars[hover].title}</span>
          <span className="text-ink-soft">{bars[hover].date}</span>
          {segments.map((s, i) => (
            <TipRow
              key={s}
              label={s}
              value={bars[hover].values[i] == null ? DASH : format(bars[hover].values[i] as number)}
              color={single ? undefined : SEGMENT_COLORS[i]}
            />
          ))}
        </ChartTip>
      )}
      <div className="flex w-full items-end gap-3 border-b border-rule-strong" style={{ height }}>
        {bars.map((bar, i) => {
          const total = totals[i]
          return (
            <button
              key={bar.id}
              type="button"
              onMouseEnter={() => setHover(i)}
              onClick={() => onOpen?.(bar.id)}
              aria-label={bar.title}
              className={cn('flex h-full min-w-0 flex-1 cursor-pointer flex-col items-center justify-end gap-1 transition-opacity', hover !== null && hover !== i && 'opacity-40')}
            >
              <span className="font-mono text-[10.5px] tabular-nums text-ink-soft">{total === null ? DASH : format(total)}</span>
              <span className="flex w-full max-w-[56px] flex-col-reverse" style={{ height: `${total === null || max === 0 ? 2 : Math.max(2, (total / max) * 82)}%` }}>
                {bar.values.map((v, s) =>
                  v === null || total === null || total === 0 ? null : (
                    <span
                      key={s}
                      className="block w-full"
                      style={{ height: `${(v / total) * 100}%`, background: single ? (i === leader ? INK : QUIET_BAR) : SEGMENT_COLORS[s] }}
                    />
                  ),
                )}
                {total === null && <span className="block h-full w-full bg-[#EDE8DF]" />}
              </span>
            </button>
          )
        })}
      </div>
      <div className="flex w-full gap-3">
        {bars.map((bar) => (
          <span key={bar.id} className="flex min-w-0 flex-1 flex-col items-center text-center">
            <span className="line-clamp-2 font-sans text-[11.5px] leading-[1.3] text-ink">{bar.title}</span>
            <span className="font-mono text-[10px] text-ink-faint">{bar.date}</span>
          </span>
        ))}
      </div>
    </div>
  )
}

/** One row per post, a horizontal stacked bar, the extra figure and the total (Threads). */
export function PostRows({
  bars,
  extra,
  format,
  onOpen,
}: {
  bars: Array<PostBar & { extra: string | null }>
  extra: string
  format: (v: number) => string
  onOpen?: (id: string) => void
}) {
  const totals = bars.map((b) => (b.values.some((v) => v !== null) ? b.values.reduce<number>((s, v) => s + (v ?? 0), 0) : null))
  const max = Math.max(0, ...totals.map((v) => v ?? 0))
  return (
    <ul className="flex w-full flex-col">
      {bars.map((bar, i) => (
        <li key={bar.id} className="border-b border-rule last:border-b-0">
          <button
            type="button"
            onClick={() => onOpen?.(bar.id)}
            className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1.5 py-2.5 text-left hover:bg-band/60 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto]"
          >
            <span className="truncate font-sans text-[13px] text-ink">{bar.title}</span>
            <span className="order-3 col-span-2 flex h-3 w-full md:order-none md:col-span-1">
              {bar.values.map((v, s) =>
                v === null || max === 0 ? null : (
                  <span key={s} className="block h-full" style={{ width: `${(v / max) * 100}%`, background: SEGMENT_COLORS[s] }} />
                ),
              )}
            </span>
            <span className="flex items-center gap-4 font-mono text-[11.5px] tabular-nums">
              {bar.extra !== null && (
                <span className="text-ink-muted">
                  {bar.extra} {extra}
                </span>
              )}
              <span className="w-8 text-right text-ink">{totals[i] === null ? DASH : format(totals[i] as number)}</span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** A light bordered icon square, the glyph beside a finding or banner. */
export function IconBox({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'danger' }) {
  return (
    <span
      className={cn(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-[6px] border bg-white',
        tone === 'danger' ? 'border-danger/30 text-danger' : 'border-rule text-ink-soft',
      )}
    >
      {children}
    </span>
  )
}

/** Two or more averages as bars, the leader ink: "Carousels 16.0 / Other posts 6.0". */
export function CompareBars({ items }: { items: Array<{ label: string; value: string; raw: number }> }) {
  const max = Math.max(0, ...items.map((i) => i.raw))
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((item, i) => (
        <li key={item.label} className="grid grid-cols-[minmax(90px,140px)_minmax(0,1fr)_auto] items-center gap-3 font-sans text-[12.5px] text-ink">
          <span className="truncate">{item.label}</span>
          <RankBar value={item.raw} max={max} highlight={i === 0} className="h-1.5" />
          <span className="font-mono text-[12px] tabular-nums">{item.value}</span>
        </li>
      ))}
    </ul>
  )
}

/** A pattern worth repeating, as a card or a full-width band, with its draft button. */
export function FindingBlock({
  icon,
  kicker,
  title,
  body,
  bars,
  cta,
  href,
  primary,
  aside,
}: {
  icon: React.ReactNode
  kicker?: string
  title: string
  body: string
  bars: Array<{ label: string; value: string; raw: number }>
  cta: string
  href: string
  primary?: boolean
  aside?: string
}) {
  return (
    <div className="flex gap-3">
      <IconBox>{icon}</IconBox>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-1">
          {kicker && <Kicker>{kicker}</Kicker>}
          <p className="font-sans text-[14.5px] font-medium text-ink">{title}</p>
        </div>
        <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{body}</p>
        {bars.length > 0 && <CompareBars items={bars} />}
        <div className="flex flex-wrap items-center gap-3">
          <Link href={href as never} className={flatButtonClass(primary ? 'primary' : 'neutral', 'sm')}>
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            {cta}
          </Link>
          {aside && <span className="font-sans text-[12px] text-ink-muted">{aside}</span>}
        </div>
      </div>
    </div>
  )
}

/** "Not reported by X": what the network does not give, each with why. */
export function NotReportedStrip({
  title,
  sub,
  items,
  boxed,
}: {
  title: string
  sub: string
  items: Array<{ id: string; title: string; body: string }>
  /** The hero layout's ruled box with six columns; otherwise four ruled columns. */
  boxed?: boolean
}) {
  if (items.length === 0) return null
  if (boxed) {
    return (
      <section className={cn(BOX, 'flex flex-col')}>
        <header className="flex flex-wrap items-baseline gap-x-2.5 border-b border-rule px-5 py-3.5">
          <h2 className="flex items-center gap-2 font-sans text-[14px] font-medium text-ink">
            <CircleDashed className="h-[13px] w-[13px] text-ink-faint" aria-hidden />
            {title}
          </h2>
          <span className="font-sans text-[13px] text-ink-muted">{sub}</span>
        </header>
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 [&>li]:border-rule max-sm:[&>li]:border-b xl:[&>li:not(:last-child)]:border-r">
          {items.map((item) => (
            <li key={item.id} className="flex flex-col gap-1 px-5 py-4">
              <span className="font-sans text-[13px] font-medium text-ink">{item.title}</span>
              <span className="font-sans text-[12px] leading-[1.45] text-ink-muted">{item.body}</span>
            </li>
          ))}
        </ul>
      </section>
    )
  }
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title={title} note={sub} />
      <ul className="grid grid-cols-1 border-y border-rule sm:grid-cols-2 lg:grid-cols-4">
        {items.map((item) => (
          <li key={item.id} className="flex flex-col gap-1.5 border-rule py-4 sm:px-4 sm:first:pl-0 max-sm:border-b lg:border-r lg:last:border-r-0">
            <span className="flex items-center gap-2 font-sans text-[13px] font-medium text-ink">
              <EyeOff className="h-[13px] w-[13px] shrink-0 text-ink-faint" aria-hidden />
              {item.title}
            </span>
            <span className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{item.body}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** "What Bluesky reports": read by Antwork, not reported, and where the native numbers are. */
export function ReportsPanel({
  title,
  labels,
  readBy,
  notRead,
  native,
  link,
}: {
  title: string
  labels: { readBy: string; notRead: string; native: string }
  readBy: Array<{ id: string; title: string; body: string }>
  notRead: Array<{ id: string; title: string; body: string }>
  native: string
  link?: { href: string; label: string; platform: string } | null
}) {
  const list = (items: typeof readBy, Icon: LucideIcon, tone: string) => (
    <ul className="flex flex-col gap-3">
      {items.map((item) => (
        <li key={item.id} className="flex gap-2.5">
          <Icon className={cn('mt-[3px] h-[13px] w-[13px] shrink-0', tone)} aria-hidden />
          <span className="flex flex-col gap-0.5">
            <span className="font-sans text-[13px] text-ink">{item.title}</span>
            <span className="font-sans text-[12px] leading-[1.45] text-ink-muted">{item.body}</span>
          </span>
        </li>
      ))}
    </ul>
  )
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={title} />
      <div className={cn(BOX, 'flex flex-col [&>div]:border-b [&>div]:border-rule [&>div:last-child]:border-b-0')}>
        <div className="flex flex-col gap-3 p-4">
          <Kicker>{labels.readBy}</Kicker>
          {list(readBy, Check, 'text-ok')}
        </div>
        <div className="flex flex-col gap-3 p-4">
          <Kicker>{labels.notRead}</Kicker>
          {list(notRead, Minus, 'text-ink-faint')}
        </div>
        <div className="flex flex-col gap-3 p-4">
          <Kicker>{labels.native}</Kicker>
          <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">{native}</p>
          {link && <ExternalButton {...link} />}
        </div>
      </div>
    </section>
  )
}

/** A quiet button out to the network, with its logo. */
export function ExternalButton({ href, label, platform }: { href: string; label: string; platform: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={flatButtonClass('neutral', 'sm', 'self-start')}>
      <PlatformLogo platform={platform} size={13} />
      {label}
      <ArrowUpRight className="h-3.5 w-3.5 text-ink-faint" aria-hidden />
    </a>
  )
}

/** The banner of the engagement and delivery layouts: why this network has so few numbers. */
export function NetworkBanner({
  platform,
  title,
  body,
  action,
}: {
  platform: string
  title: string
  body: string
  action?: React.ReactNode
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-rule px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="flex gap-3">
        <span className="pt-0.5">
          <PlatformLogo platform={platform} size={22} />
        </span>
        <span className="flex flex-col gap-1">
          <span className="font-sans text-[14px] font-medium text-ink">{title}</span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-soft">{body}</span>
        </span>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

/** Who this is, its state, and the few facts that frame its numbers (bar layout). */
export function IdentityBar({
  platform,
  name,
  meta,
  status,
  stats,
}: {
  platform: string
  name: string
  meta: string
  status: React.ReactNode
  stats: Array<{ label: string; value: string }>
}) {
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex min-w-0 items-center gap-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] border border-rule bg-white">
          <PlatformLogo platform={platform} size={18} />
        </span>
        <span className="flex min-w-0 flex-col">
          <span className="truncate font-sans text-[15px] text-ink">{name}</span>
          <span className="truncate font-sans text-[12.5px] text-ink-muted">{meta}</span>
        </span>
        {status ? <span className="ml-2 shrink-0 rounded-[4px] border border-rule bg-white px-2 py-1">{status}</span> : null}
      </div>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:flex lg:gap-0">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col gap-0.5 border-rule lg:border-l lg:px-4 lg:text-right lg:last:pr-0">
            <dt className="font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink-muted">{s.label}</dt>
            <dd className="font-sans text-[13.5px] text-ink">{s.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/** Access lapsed: what stopped, and the one button that fixes it. */
export function ReconnectBanner({ title, body, cta, href }: { title: string; body: string; cta: string; href: string }) {
  return (
    <div className="flex flex-col gap-3 rounded-[6px] border border-danger/25 bg-[#FBEDEA] px-5 py-4 md:flex-row md:items-center md:justify-between">
      <div className="flex gap-3">
        <IconBox tone="danger">
          <Unplug className="h-[14px] w-[14px]" aria-hidden />
        </IconBox>
        <span className="flex flex-col gap-1">
          <span className="font-sans text-[14px] font-medium text-ink">{title}</span>
          <span className="font-sans text-[13px] leading-[1.5] text-ink-soft">{body}</span>
        </span>
      </div>
      <Link href={href as never} className={flatButtonClass('primary', 'sm', 'shrink-0 self-start md:self-center')}>
        <RefreshCw className="h-3.5 w-3.5" aria-hidden />
        {cta}
      </Link>
    </div>
  )
}

/** An empty chart area that says why it is empty. */
export function EmptyChart({ title, body, height = 160 }: { title: string; body: string; height?: number }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 rounded-[4px] bg-band/70 px-6 text-center" style={{ minHeight: height }}>
      <span className="font-sans text-[13px] text-ink">{title}</span>
      <span className="font-sans text-[12.5px] text-ink-muted">{body}</span>
    </div>
  )
}

/** A table that scrolls sideways on a phone rather than squeezing its columns. */
export function TableFrame({ minWidth = 640, children }: { minWidth?: number; children: React.ReactNode }) {
  return (
    <div className={cn(BOX, 'w-full overflow-x-auto')}>
      <div style={{ minWidth }}>{children}</div>
    </div>
  )
}

/** The header row of a table frame: muted mono capitals. */
export function TableHead({ template, children }: { template: string; children: React.ReactNode }) {
  return (
    <div
      className="grid items-center gap-3 border-b border-rule px-4 py-2.5 font-mono text-[9.5px] uppercase tracking-[0.12em] text-ink-muted"
      style={{ gridTemplateColumns: template }}
    >
      {children}
    </div>
  )
}
