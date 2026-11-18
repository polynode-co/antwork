'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { PerformanceRow } from '@/lib/metrics/performance'
import { networkWins } from '@/lib/metrics/version-comparison'
import { BOX, SectionHead } from './analytics-cards'
import { DASH, PlatformLogo } from './analytics-ui'
import { RankBar } from './charts'

const COLUMNS = 'grid-cols-[minmax(0,1fr)_minmax(90px,160px)_64px_72px]'
const HEAD = 'font-mono text-[10px] font-normal uppercase tracking-[0.12em] text-ink-muted'

/**
 * "Best network for the same post": over the window's posts that went out on
 * several networks, which network's version did best how often, and by what
 * median ratio over the runner-up (`networkWins`, MCP and the API's
 * `findings.networkWins`). From the rows the page already holds; nothing
 * renders until one such post has numbers on two versions.
 */
export function BestNetwork({ rows, days }: { rows: PerformanceRow[]; days: number }) {
  const t = useTranslations('analytics.v3.bestNetwork')
  const wins = React.useMemo(() => networkWins(rows), [rows])
  if (wins.comparedPosts === 0) return null

  const name = (platform: string) => getPlatformDisplayName(platform)
  const leader = wins.leader
  const headline = leader
    ? t('leader', { platform: name(leader.platform), wins: leader.wins, total: wins.comparedPosts })
    : t('noLeader', { total: wins.comparedPosts })
  const by = leader?.medianRatio != null ? t('byMedian', { ratio: leader.medianRatio }) : null

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={t('title')} note={t('sub', { days })} />
      <div className={BOX}>
        <p className="border-b border-rule px-4 py-3 font-sans text-[13.5px] text-ink">
          <span className="font-medium">{headline}</span>
          {by && <span className="text-ink-soft"> · {by}</span>}
        </p>
        <div className="overflow-x-auto">
          <div className="min-w-[380px]" role="table">
            <div role="row" className={cn('grid items-center gap-x-4 border-b border-rule px-4 py-2', COLUMNS)}>
              <span role="columnheader" className={HEAD}>{t('network')}</span>
              <span role="columnheader" className={HEAD}>{t('wins')}</span>
              <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('winRate')}</span>
              <span role="columnheader" className={cn(HEAD, 'text-right')}>{t('medianRatio')}</span>
            </div>
            {wins.platforms.map((p) => (
              <div key={p.platform} role="row" className={cn('grid items-center gap-x-4 border-b border-rule px-4 py-2 last:border-b-0', COLUMNS)}>
                <span role="cell" className="flex min-w-0 items-center gap-2">
                  <PlatformLogo platform={p.platform} size={14} />
                  <span className="truncate font-sans text-[13px] text-ink">{name(p.platform)}</span>
                </span>
                <span role="cell" className="flex items-center gap-2">
                  <RankBar value={p.wins} max={p.comparedPosts} highlight={leader?.platform === p.platform} />
                  <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink">{t('winsOf', { wins: p.wins, total: p.comparedPosts })}</span>
                </span>
                <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">{`${p.winRate}%`}</span>
                <span role="cell" className="text-right font-mono text-[12px] tabular-nums text-ink-soft">
                  {p.medianRatio === null ? DASH : `${p.medianRatio}×`}
                </span>
              </div>
            ))}
          </div>
        </div>
        <p className="border-t border-rule px-4 py-2.5 font-sans text-[12px] leading-[1.5] text-ink-muted">
          {wins.enoughData ? t('note') : t('fewPosts', { count: wins.comparedPosts, needed: wins.needed })}
        </p>
      </div>
    </section>
  )
}
