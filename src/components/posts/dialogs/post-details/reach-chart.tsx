'use client'

import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import type { ReachDay } from '@/lib/metrics/post-reach-series'

/**
 * Reach earned on each of the post's first seven days.
 *
 * An unobserved day is a dashed stub, not a zero bar, and a reading that covers
 * several days is drawn lighter with a note, because its bar is several days'
 * worth landing on one.
 */
export function ReachChart({ days, basisLabel }: { days: ReachDay[]; basisLabel: string }) {
  const t = useTranslations('posts.details')
  const values = days.map((d) => d.value ?? 0)
  const max = Math.max(...values, 1)
  const total = values.reduce((a, b) => a + b, 0)
  const dayOne = days[0]?.value
  const showShare = typeof dayOne === 'number' && total > 0 && days[0].spanDays === 1

  return (
    <div className="flex flex-col gap-3">
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8C857D]">
        {t('firstDays', { basis: basisLabel })}
      </span>
      <div className="flex items-end gap-2 h-24 border-b border-rule">
        {days.map((d, i) => (
          <div key={d.ageDay} className="flex-1 h-full flex flex-col justify-end">
            {d.value === null ? (
              <span title={t('noReading')} className="block h-[3px] border-t border-dashed border-[#D8D3C9]" />
            ) : (
              <span
                title={d.spanDays > 1 ? t('spanNote', { days: d.spanDays }) : String(d.value)}
                className={cn(
                  'block rounded-t-[2px]',
                  i === 0 ? 'bg-flame' : 'bg-[#D8D3C9]',
                  d.spanDays > 1 && 'opacity-50'
                )}
                style={{ height: `${Math.max(3, Math.round((d.value / max) * 88))}px` }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        {days.map((d) => (
          <span key={d.ageDay} className="flex-1 text-center font-mono text-[9.5px] text-ink-muted">
            {t('dayShort', { n: d.ageDay + 1 })}
          </span>
        ))}
      </div>
      {showShare && (
        <p className="font-sans text-[11.5px] leading-[1.45] text-ink-muted">
          {t('dayOneShare', { pct: Math.round((dayOne / total) * 100) })}
        </p>
      )}
    </div>
  )
}
