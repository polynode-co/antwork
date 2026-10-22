'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useBestTimes } from '@/hooks/use-best-times'
import type { BestTimeBasis } from '@/lib/best-times/engine'
import { cn } from '@/lib/utils'
import { AnalyticsPanel } from './analytics-ui'

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const

/**
 * This account's three best windows to post (lib/best-times), each saying
 * what it rests on: the account's own posts, Antwork accounts on the same
 * network, or the published study. The heatmap beside it shows what HAS
 * happened; this says what to do next.
 */
export function BestTimePanel({ workspaceId, accountId, className }: { workspaceId: string; accountId: string; className?: string }) {
  const t = useTranslations('analytics.v2.bestTime')
  const tDay = useTranslations('analytics.heatmap.dayLong')
  const locale = useLocale()
  const best = useBestTimes(workspaceId, accountId)

  const hour = (h: number) =>
    new Date(2000, 0, 1, h).toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', { hour: 'numeric', minute: '2-digit' })

  return (
    <AnalyticsPanel title={t('title')} note={t('note')} className={className}>
      <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
        {!best ? (
          <p className="font-sans text-[12.5px] text-ink-muted">{t('loading')}</p>
        ) : (
          <>
            <ol className="flex flex-col gap-2">
              {best.top.map((w, i) => (
                <li key={`${w.day}-${w.hour}`} className="flex items-center gap-3">
                  <span className="w-5 shrink-0 font-mono text-[11px] text-ink-muted tabular-nums">{i + 1}</span>
                  <span className="flex-1 min-w-0 font-sans text-[14px] font-semibold text-ink">
                    {tDay(DAY_KEYS[w.day])} · {hour(w.hour)}
                  </span>
                  <BasisChip basis={w.basis} label={t(`basis.${w.basis}`)} />
                </li>
              ))}
            </ol>
            <p className="font-sans text-[11.5px] leading-[1.45] text-ink-muted">
              {best.basedOnPosts > 0 ? t('basedOn', { count: best.basedOnPosts }) : t('noPostsYet')}{' '}
              {t('timezone', { zone: best.timezone.replace(/_/g, ' ') })}
            </p>
          </>
        )}
      </div>
    </AnalyticsPanel>
  )
}

function BasisChip({ basis, label }: { basis: BestTimeBasis; label: string }) {
  return (
    <span
      className={cn(
        'shrink-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-[0.08em]',
        basis === 'yours' ? 'border-ink bg-flame-tint text-ink' : 'border-rule bg-band text-ink-muted',
      )}
    >
      {label}
    </span>
  )
}
