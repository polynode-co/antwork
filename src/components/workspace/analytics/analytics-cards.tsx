'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Unplug } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { AccountStatus } from '@/lib/metrics/analytics-overview'
import type { PerformanceAccount } from '@/lib/metrics/performance'
import { formatRate, TIME_BANDS, WEEKDAYS, type SlotHeatmap } from '@/lib/metrics/analytics-summary'
import { ChartTip, TipRow } from './charts'
import { PlatformLogo, useShortDate } from './analytics-ui'

/**
 * The v3 analytics frames (MgB71 in antwork.pen): a section is a quiet title
 * with one plain note beside it, over a white box with a 1px rule and 6px
 * corners. No shadows, no tinted headers.
 */

/** "By account   Click a row to open that account", with an action on the right. */
export function SectionHead({
  title,
  note,
  actions,
  className,
}: {
  title: React.ReactNode
  note?: React.ReactNode
  actions?: React.ReactNode
  className?: string
}) {
  return (
    <header className={cn('flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1', className)}>
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <h2 className="font-sans text-[14px] font-medium text-ink">{title}</h2>
        {note && <p className="font-sans text-[13px] text-ink-muted">{note}</p>}
      </div>
      {actions && <div className="flex items-center gap-3">{actions}</div>}
    </header>
  )
}

/** The ruled white box a section's content sits in. */
export const BOX = 'rounded-[6px] border border-rule bg-white'

/** A titled section in its box: the single-account view's charts. */
export function ChartCard({
  title,
  note,
  actions,
  className,
  children,
}: {
  title?: React.ReactNode
  note?: React.ReactNode
  actions?: React.ReactNode
  className?: string
  children: React.ReactNode
}) {
  return (
    <section className={cn('flex min-w-0 flex-col gap-3', className)}>
      {(title || actions) && <SectionHead title={title} note={note} actions={actions} />}
      <div className={cn(BOX, 'flex min-w-0 flex-1 flex-col gap-4 p-5')}>{children}</div>
    </section>
  )
}

export function Legend({ items }: { items: Array<{ id?: string; label: string; color: string; platform?: string }> }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {items.map((it) => (
        <span key={it.id ?? it.label} className="flex items-center gap-1.5 font-sans text-[12px] text-ink-soft">
          <span className="h-2 w-2 rounded-[2px]" style={{ background: it.color }} />
          {it.platform && <PlatformLogo platform={it.platform} size={12} />}
          {it.label}
        </span>
      ))}
    </div>
  )
}

/** The cell colour for a slot: white when nothing was posted, never the palest orange. */
function cellStyle(level: number | null): React.CSSProperties {
  return level === null ? { background: '#FFFFFF' } : { background: `rgba(255, 109, 31, ${(0.12 + level * 0.78).toFixed(2)})` }
}

/**
 * When posts did best: weekday rows, four-hour columns, cell colour by mean
 * engagement rate, the best slot outlined and named. Then the one sentence
 * that says what the grid shows.
 */
export function HeatmapGrid({ heatmap, emptyNote }: { heatmap: SlotHeatmap; /** Replaces the closing sentence when no slot has a rate at all. */ emptyNote?: string }) {
  const t = useTranslations('analytics.v2.timing')
  const tDay = useTranslations('analytics.heatmap.dayLong')
  const t3 = useTranslations('analytics.v3.heatmap')
  const locale = useLocale()
  const day = (weekday: number) =>
    new Date(2024, 0, 1 + ((weekday + 6) % 7)).toLocaleDateString(locale, { weekday: 'short' })
  const slot = (weekday: number, band: string) => heatmap.slots.find((s) => s.weekday === weekday && s.bandKey === band)
  const peak = heatmap.peak ?? 0
  const [hover, setHover] = React.useState<{ wd: number; band: string; left: number; top: number } | null>(null)
  const hovered = hover ? slot(hover.wd, hover.band) : undefined
  const bandOf = (key: string) => TIME_BANDS.find((b) => b.key === key)
  const pad = (h: number | undefined) => `${String(h ?? 0).padStart(2, '0')}:00`
  const best = heatmap.best
  const bestBand = best ? bandOf(best.bandKey) : undefined
  const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="relative flex w-full flex-col gap-1" onMouseLeave={() => setHover(null)}>
        {hover && (
          <ChartTip left={hover.left} top={hover.top}>
            <span className="font-medium text-ink">
              {day(hover.wd)} {pad(bandOf(hover.band)?.startHour)}–{pad(bandOf(hover.band)?.endHour)}
            </span>
            {hovered && hovered.rate !== null ? (
              <>
                <TipRow label={t('cRate')} value={formatRate(hovered.rate)} />
                <TipRow label={t('cPosts')} value={hovered.posts} />
              </>
            ) : (
              <span className="text-ink-soft">{t('cEmpty')}</span>
            )}
          </ChartTip>
        )}
        <div className="flex w-full gap-1 pl-9">
          {TIME_BANDS.map((b) => (
            <span key={b.key} className="flex-1 text-center font-mono text-[10px] text-ink-faint">
              {pad(b.startHour)}
            </span>
          ))}
        </div>
        {WEEKDAYS.map((wd, row) => (
          <div key={wd} className="flex w-full items-center gap-1">
            <span className="w-8 shrink-0 font-mono text-[10px] text-ink-faint">{day(wd)}</span>
            {TIME_BANDS.map((b, col) => {
              const s = slot(wd, b.key)
              const isBest = best && best.weekday === wd && best.bandKey === b.key
              const level = s?.rate != null && peak > 0 ? s.rate / peak : null
              const on = hover?.wd === wd && hover.band === b.key
              return (
                <span
                  key={b.key}
                  onMouseEnter={() =>
                    setHover({ wd, band: b.key, left: ((col + 0.5) / TIME_BANDS.length) * 100, top: 20 + row * 28 })
                  }
                  className={cn(
                    'flex h-6 flex-1 cursor-pointer items-center justify-center rounded-[3px] border font-mono text-[9px] font-medium tracking-[0.06em] text-white',
                    isBest ? 'border-ink border-[1.5px]' : level === null ? 'border-rule' : 'border-transparent',
                    on && !isBest && 'border-ink',
                  )}
                  style={cellStyle(level)}
                >
                  {isBest ? t('best') : null}
                </span>
              )
            })}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 font-sans text-[11.5px] text-ink-muted">
        <span className="flex items-center gap-1.5">
          {t('legendLow')}
          {[0.15, 0.4, 0.65, 0.9].map((l) => (
            <span key={l} className="h-2.5 w-4 rounded-[2px]" style={cellStyle(l)} aria-hidden />
          ))}
          {t3('higher')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-4 rounded-[2px] border border-rule bg-white" aria-hidden />
          {t('legendEmpty')}
        </span>
      </div>
      <p className="font-sans text-[13px] leading-[1.5] text-ink-soft">
        {emptyNote && heatmap.peak === null
          ? emptyNote
          : best && bestBand
          ? t('note', {
              day: tDay(DAY_KEYS[best.weekday]),
              from: pad(bestBand.startHour).slice(0, 2),
              to: pad(bestBand.endHour).slice(0, 2),
              rate: formatRate(best.rate),
              count: best.posts,
            })
          : t('noBest', { min: 3 })}
      </p>
    </div>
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

const DOT: Record<AccountStatus, string> = {
  live: 'bg-ok',
  collecting: 'bg-ink-faint',
  followersUnsupported: 'bg-ink-faint',
  review: 'bg-flame',
  scope: 'bg-flame',
  reconnect: '',
  disconnected: 'bg-ink-faint',
}

/**
 * What state an account's numbers are in, as a dot and a few words. Nothing
 * for an account whose numbers are all there: only an exception is said.
 */
export function StatusChip({ status, platform, since }: { status: AccountStatus; platform: string; since?: string | null }) {
  const t = useTranslations('analytics.v2.status')
  const shortDate = useShortDate()
  if (status === 'live') return null
  const text =
    status === 'review'
      ? t(platform === 'instagram' || platform === 'threads' ? 'reviewMeta' : 'review')
      : status === 'scope'
        ? t('scope', { platform: getPlatformDisplayName(platform) })
        : status === 'collecting' && since
          ? t('collectingSince', { date: shortDate(since) })
          : t(status)
  return (
    <span
      className={cn(
        'inline-flex min-w-0 items-center gap-1.5 whitespace-nowrap font-sans text-[12.5px]',
        status === 'reconnect' ? 'text-danger' : 'text-ink-muted',
      )}
    >
      {status === 'reconnect' ? (
        <Unplug size={12} aria-hidden />
      ) : (
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT[status])} aria-hidden />
      )}
      <span className="truncate">{text}</span>
    </span>
  )
}
