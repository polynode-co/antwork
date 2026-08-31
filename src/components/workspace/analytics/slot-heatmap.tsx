'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Zap } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  formatRate,
  TIME_BANDS,
  WEEKDAYS,
  type SlotHeatmap,
} from '@/lib/metrics/analytics-summary'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/**
 * Engagement rate by weekday and time band.
 *
 * A slot with no posts is drawn EMPTY, not cold. Those are different claims:
 * "nobody engaged at 3am on a Tuesday" versus "you have never posted then", and
 * on a workspace with eight posts across 42 slots almost every cell is the
 * second. A dashed outline says so.
 *
 * The callout underneath appears only when the winning slot clears
 * `MIN_POSTS_FOR_BEST`; below that the panel simply names no best slot rather
 * than naming a slot chosen by one lucky post.
 */
export function SlotHeatmapPanel({
  heatmap,
  selected,
  onSelect,
}: {
  heatmap: SlotHeatmap
  /** The slot the posts panel is currently narrowed to, if any. */
  selected?: { weekday: number; bandKey: string } | null
  /** Toggles that narrowing. Passing the selected slot again clears it. */
  onSelect?: (slot: { weekday: number; bandKey: string } | null) => void
}) {
  const t = useTranslations('analytics.heatmap')

  const cellFor = (weekday: number, bandKey: string) =>
    heatmap.slots.find((s) => s.weekday === weekday && s.bandKey === bandKey)


  return (
    <div className="flex h-full w-full shrink-0 flex-col gap-3.5 rounded-[4px] border-[1.5px] border-ink bg-paper p-5 shadow-[0_3px_0_0_theme(colors.lift)] lg:w-[378px]">
      <div className="flex flex-col gap-1">
        <h3 className="font-sans text-[15px] font-semibold text-ink">{t('title')}</h3>
        <p className="font-sans text-[12px] text-ink-muted">{t('subtitle')}</p>
      </div>

      <div className="flex flex-col gap-[5px]">
        {TIME_BANDS.map((band) => (
          <div key={band.key} className="flex items-center gap-[5px]">
            <span className="w-[40px] shrink-0 font-mono text-[9px] text-[#8C857D] tabular-nums">
              {t('band', { from: band.startHour, to: band.endHour })}
            </span>
            {WEEKDAYS.map((weekday) => {
              const slot = cellFor(weekday, band.key)
              const empty = !slot || slot.rate === null
              // Floored at 0.12 so a populated-but-weak slot is still visibly a
              // slot you have used.
              const intensity =
                !empty && heatmap.peak
                  ? Math.max((slot.rate as number) / heatmap.peak, 0.12)
                  : 0
              const isBest =
                heatmap.best &&
                slot &&
                heatmap.best.weekday === slot.weekday &&
                heatmap.best.bandKey === slot.bandKey

              const isSelected =
                selected && slot && selected.weekday === weekday && selected.bandKey === band.key
              // An empty cell has nothing to show, so it stays inert rather
              // than offering a click that would blank the panel beside it.
              const clickable = Boolean(onSelect) && !empty

              return (
                <button
                  key={`${band.key}-${weekday}`}
                  type="button"
                  disabled={!clickable}
                  aria-pressed={Boolean(isSelected)}
                  title={
                    empty
                      ? t('cellEmpty')
                      : t(isSelected ? 'cellSelected' : 'cell', {
                          rate: formatRate(slot.rate),
                          posts: slot.posts,
                        })
                  }
                  onClick={() =>
                    onSelect?.(isSelected ? null : { weekday, bandKey: band.key })
                  }
                  className={cn(
                    'h-[38px] flex-1 rounded-[3px] transition-[outline,opacity]',
                    empty && 'border border-dashed border-rule',
                    isBest && !isSelected && 'border-[1.5px] border-ink',
                    isSelected && 'outline outline-2 outline-offset-1 outline-ink',
                    clickable && 'cursor-pointer hover:opacity-80',
                    'disabled:cursor-default focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-flame'
                  )}
                  style={empty ? undefined : { backgroundColor: `rgba(255, 109, 31, ${intensity})` }}
                />
              )
            })}
          </div>
        ))}

        <div className="flex items-center gap-[5px]">
          <span className="h-[10px] w-[40px] shrink-0" />
          {WEEKDAYS.map((weekday) => (
            <span
              key={weekday}
              className="flex-1 text-center font-mono text-[9px] text-[#8C857D]"
            >
              {t(`day.${DAY_KEYS[weekday]}`)}
            </span>
          ))}
        </div>
      </div>

      {/* Shown only when there is a strongest slot to name.
          It used to fall back to "not enough history yet: a slot needs 3 posts
          to mean anything", which is a paragraph explaining that the panel
          above it is empty — visible directly under an empty grid that already
          said so. Same rule KpiRow follows with its delta badge: an empty space
          is a better answer than a sentence about not having one. */}
      {heatmap.best && (
        <div className="mt-auto flex items-center gap-2.5 rounded-[3px] bg-flame-tint px-3 py-2.5">
          <Zap className="h-[13px] w-[13px] shrink-0 text-flame" />
          <p className="flex-1 font-sans text-[12px] leading-[1.45] text-ink">
            {t('best', {
              day: t(`dayLong.${DAY_KEYS[heatmap.best.weekday]}`),
              from: TIME_BANDS.find((b) => b.key === heatmap.best?.bandKey)?.startHour ?? 0,
              to: TIME_BANDS.find((b) => b.key === heatmap.best?.bandKey)?.endHour ?? 0,
            })}
          </p>
        </div>
      )}
    </div>
  )
}
