'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { formatRate, MIN_POSTS_FOR_BEST, TIME_BANDS, WEEKDAYS, type HeatSlot, type SlotHeatmap } from '@/lib/metrics/analytics-summary'
import type { BestTimes, BestTimeWindow } from '@/lib/best-times/engine'
import { AnalyticsPanel } from './analytics-ui'

/** `analytics.heatmap.dayLong` keys by `Date.getDay()`, the heatmap's weekday. */
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/** The frame's ramp, coolest first. */
const RAMP = ['#FFD9C2', '#FFB48A', '#FF8A4F'] as const
const BEST = '#FF6D1F'

type Band = (typeof TIME_BANDS)[number]

interface Pick {
  rank: number
  window: BestTimeWindow
  /** The heatmap's weekday (`Date.getDay()`); best times count Monday as 0. */
  weekday: number
  bandKey: Band['key']
}

/** Best-time windows placed on the heatmap's cells. */
function picksFrom(best: BestTimes | null | undefined): Pick[] {
  return (best?.top ?? []).flatMap((window, i) => {
    const band = TIME_BANDS.find((b) => window.hour >= b.startHour && window.hour < b.endHour)
    return band ? [{ rank: i + 1, window, weekday: (window.day + 1) % 7, bandKey: band.key }] : []
  })
}

/**
 * When to post, in one grid: what HAS worked (engagement by weekday and
 * four-hour band, from this window's posts) and, on an account, where to post
 * NEXT (the three best-time windows, numbered on their cells).
 *
 * These were two panels, a heatmap and a list of times, that answered the same
 * question side by side without pointing at each other. Hovering or tapping a
 * cell, or a suggested time under the grid, says what that slot holds in a
 * line under it, so the grid reads without a tooltip hunt.
 *
 * A slot with no posts is EMPTY, not cold: "you never posted then" is not
 * "nobody engaged then". The best slot is named only once it has
 * `MIN_POSTS_FOR_BEST` posts, so one lucky post does not become a rule.
 */
export function TimingHeatmap({
  heatmap,
  best,
  title,
  note,
  className,
}: {
  heatmap: SlotHeatmap
  /** An account's best-time windows; undefined where there are none to show (all accounts). */
  best?: BestTimes | null
  title: string
  note: string
  className?: string
}) {
  const t = useTranslations('analytics.v2.timing')
  const tBest = useTranslations('analytics.v2.bestTime')
  const tDay = useTranslations('analytics.heatmap.dayLong')
  const locale = useLocale()
  const [focus, setFocus] = React.useState<{ weekday: number; bandKey: Band['key'] } | null>(null)

  const picks = picksFrom(best)
  const slotAt = (weekday: number, bandKey: string): HeatSlot | undefined =>
    heatmap.slots.find((s) => s.weekday === weekday && s.bandKey === bandKey)
  const pickAt = (weekday: number, bandKey: string) => picks.find((p) => p.weekday === weekday && p.bandKey === bandKey)
  const isBest = (weekday: number, bandKey: string) =>
    Boolean(heatmap.best && heatmap.best.weekday === weekday && heatmap.best.bandKey === bandKey)

  const hour = (h: number) =>
    new Date(2000, 0, 1, h).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', { hour: 'numeric', minute: '2-digit' })
  const span = (band: Band) => t('span', { from: String(band.startHour).padStart(2, '0'), to: String(band.endHour).padStart(2, '0') })

  /** The line under the grid for one cell: its numbers, and its suggestion if it holds one. */
  const describe = (weekday: number, bandKey: Band['key']): string => {
    const band = TIME_BANDS.find((b) => b.key === bandKey) as Band
    const slot = slotAt(weekday, bandKey)
    const where = `${tDay(DAY_KEYS[weekday])} ${span(band)}`
    const numbers =
      slot && slot.rate !== null
        ? t('cellInfo', { where, rate: formatRate(slot.rate), count: slot.posts })
        : t('cellInfoEmpty', { where })
    const pick = pickAt(weekday, bandKey)
    return pick
      ? `${numbers} ${t('pickInfo', { rank: pick.rank, time: hour(pick.window.hour), basis: tBest(`basis.${pick.window.basis}`) })}`
      : numbers
  }

  const bestBand = heatmap.best ? TIME_BANDS.find((b) => b.key === heatmap.best?.bandKey) : undefined
  const summary = heatmap.best && bestBand
    ? t('note', {
        day: tDay(DAY_KEYS[heatmap.best.weekday]),
        from: bestBand.startHour,
        to: bestBand.endHour,
        rate: formatRate(heatmap.best.rate),
        count: heatmap.best.posts,
      })
    : t('noBest', { min: MIN_POSTS_FOR_BEST })
  const readout = focus ? describe(focus.weekday, focus.bandKey) : summary

  return (
    <AnalyticsPanel title={title} note={note} className={className}>
      {/* Grid on the left, where to post next beside it once there is room: the
          list under the grid made a tall panel that left its neighbour's
          column empty (2026-10-23). */}
      <div className="flex flex-col lg:flex-row" onMouseLeave={() => setFocus(null)}>
        <div className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-4 sm:px-5">
          <div className="flex flex-col gap-1" role="grid" aria-label={title}>
            <div className="flex gap-1" role="row">
              <span className="w-11 shrink-0" />
              {TIME_BANDS.map((band) => (
                <span
                  key={band.key}
                  role="columnheader"
                  className="flex-1 text-center font-sans text-[11px] font-medium text-ink-muted tabular-nums"
                >
                  {t('band', { from: String(band.startHour).padStart(2, '0'), to: String(band.endHour).padStart(2, '0') })}
                </span>
              ))}
            </div>
            {WEEKDAYS.map((weekday) => (
              <div key={weekday} className="flex items-center gap-1" role="row">
                <span role="rowheader" className="w-11 shrink-0 font-sans text-[12px] font-semibold text-ink-soft">
                  {tDay(DAY_KEYS[weekday]).slice(0, 3)}
                </span>
                {TIME_BANDS.map((band) => {
                  const slot = slotAt(weekday, band.key)
                  const empty = !slot || slot.rate === null
                  const share = !empty && heatmap.peak ? (slot.rate as number) / heatmap.peak : 0
                  const best = isBest(weekday, band.key)
                  const pick = pickAt(weekday, band.key)
                  const focused = focus?.weekday === weekday && focus.bandKey === band.key
                  return (
                    <button
                      key={band.key}
                      type="button"
                      role="gridcell"
                      aria-label={describe(weekday, band.key)}
                      onMouseEnter={() => setFocus({ weekday, bandKey: band.key })}
                      onFocus={() => setFocus({ weekday, bandKey: band.key })}
                      onClick={() => setFocus({ weekday, bandKey: band.key })}
                      className={cn(
                        'relative flex h-[30px] flex-1 items-center justify-center rounded-[2px] outline-none transition-shadow',
                        empty && 'border border-dashed border-rule bg-[#F4EFE7]',
                        focused && 'ring-2 ring-ink ring-offset-1 ring-offset-paper',
                      )}
                      style={
                        empty
                          ? undefined
                          : { backgroundColor: best ? BEST : RAMP[Math.min(RAMP.length - 1, Math.floor(share * RAMP.length))] }
                      }
                    >
                      {pick && (
                        <span className="flex h-[18px] w-[18px] items-center justify-center rounded-full bg-ink font-sans text-[10.5px] font-bold text-paper">
                          {pick.rank}
                        </span>
                      )}
                      {!pick && best && <span className="font-sans text-[10px] font-bold uppercase text-white">{t('best')}</span>}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>

          {/* The readout: the hovered slot, or the strongest one when nothing is. */}
          <p aria-live="polite" className="min-h-[40px] rounded-[3px] bg-band px-3 py-2 font-sans text-[13px] leading-[1.45] text-ink">
            {readout}
          </p>

          <Legend picks={picks.length > 0} />
        </div>

        {best !== undefined && (
          <div className="flex flex-col gap-2 border-t border-rule px-4 py-4 sm:px-5 lg:w-[360px] lg:shrink-0 lg:border-l lg:border-t-0">
            <h3 className="font-sans text-[13.5px] font-semibold text-ink">{t('picksTitle')}</h3>
            {!best ? (
              <p className="font-sans text-[12.5px] text-ink-muted">{tBest('loading')}</p>
            ) : (
              <>
                <ol className="flex flex-col gap-1">
                  {picks.map((p) => (
                    <li key={p.rank}>
                      <button
                        type="button"
                        onMouseEnter={() => setFocus({ weekday: p.weekday, bandKey: p.bandKey })}
                        onFocus={() => setFocus({ weekday: p.weekday, bandKey: p.bandKey })}
                        onClick={() => setFocus({ weekday: p.weekday, bandKey: p.bandKey })}
                        className="flex w-full items-center gap-3 rounded-[3px] px-2 py-1.5 text-left transition-colors hover:bg-band"
                      >
                        <span className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-full bg-ink font-sans text-[11px] font-bold text-paper">
                          {p.rank}
                        </span>
                        <span className="min-w-0 flex-1 font-sans text-[14px] font-semibold text-ink">
                          {tDay(DAY_KEYS[p.weekday])} · {hour(p.window.hour)}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 rounded-[3px] border px-1.5 py-0.5 font-sans text-[11px] font-semibold',
                            p.window.basis === 'yours' ? 'border-ink bg-flame-tint text-ink' : 'border-rule bg-band text-ink-muted',
                          )}
                        >
                          {tBest(`basis.${p.window.basis}`)}
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
                <p className="font-sans text-[11.5px] leading-[1.45] text-ink-muted">
                  {best.basedOnPosts > 0 ? tBest('basedOn', { count: best.basedOnPosts }) : tBest('noPostsYet')}{' '}
                  {tBest('timezone', { zone: best.timezone.replace(/_/g, ' ') })}
                </p>
              </>
            )}
          </div>
        )}
      </div>
    </AnalyticsPanel>
  )
}

function Legend({ picks }: { picks: boolean }) {
  const t = useTranslations('analytics.v2.timing')
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-sans text-[12px] text-ink-muted">
      <span className="flex items-center gap-1.5">
        {t('legendLow')}
        <span className="flex gap-px" aria-hidden>
          {RAMP.map((c) => (
            <span key={c} className="h-3 w-4 rounded-[1px]" style={{ backgroundColor: c }} />
          ))}
          <span className="h-3 w-4 rounded-[1px]" style={{ backgroundColor: BEST }} />
        </span>
        {t('legendHigh')}
      </span>
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="h-3 w-4 rounded-[1px] border border-dashed border-rule bg-[#F4EFE7]" />
        {t('legendEmpty')}
      </span>
      {picks && (
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="flex h-[14px] w-[14px] items-center justify-center rounded-full bg-ink text-[8.5px] font-bold text-paper">
            1
          </span>
          {t('legendPick')}
        </span>
      )}
    </div>
  )
}
