'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { cn } from '@/lib/utils'
import { PanelHeader, agentPanelClass, panelClass } from '@/components/ui/app-surface'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { formatRate, TIME_BANDS } from '@/lib/metrics/analytics-summary'
import type { Insight } from '@/lib/metrics/analytics-insights'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

const platformName = (platform: string) =>
  PLATFORM_BRAND[platform as SocialPlatform]?.name ?? platform

/** The comparison as bars, the larger in flame, scaled to the larger. */
function MiniBars({ values }: { values: number[] }) {
  const peak = Math.max(...values, 0)
  const top = values.indexOf(peak)
  return (
    <div className="flex h-[44px] shrink-0 items-end gap-[3px]" aria-hidden>
      {values.map((value, i) => (
        <span
          key={i}
          className={cn('w-[18px]', i === top ? 'bg-flame' : 'bg-[#D8D3C9]')}
          style={{ height: `${peak > 0 ? Math.max((value / peak) * 100, 6) : 6}%` }}
        />
      ))}
    </div>
  )
}

/**
 * What the window's numbers say, in sentences.
 *
 * Every line comes from `deriveInsights`, which only compares numbers this
 * page already shows and stays silent below a floor of posts. The strip under
 * it is the one agent surface on the page: the agent reads these same rows
 * through `get_performance`, so what is true here is what it drafts against.
 */
export function AgentInsightsPanel({
  insights,
  className,
}: {
  insights: Insight[]
  className?: string
}) {
  const t = useTranslations('analytics.insights')
  const tDay = useTranslations('analytics.heatmap.dayLong')

  const describe = (insight: Insight): { title: string; body: string } => {
    switch (insight.kind) {
      case 'bestNetwork':
        return {
          title: t('bestNetwork.title', { platform: platformName(insight.platform) }),
          body: t('bestNetwork.body', {
            rate: formatRate(insight.rate),
            posts: insight.posts,
            other: platformName(insight.runnerUp.platform),
            otherRate: formatRate(insight.runnerUp.rate),
          }),
        }
      case 'bestSlot': {
        const band = TIME_BANDS.find((b) => b.key === insight.bandKey)
        return {
          title: t('bestSlot.title', {
            day: tDay(DAY_KEYS[insight.weekday]),
            from: band?.startHour ?? 0,
            to: band?.endHour ?? 0,
          }),
          body: t('bestSlot.body', {
            rate: formatRate(insight.rate),
            posts: insight.posts,
            overall: formatRate(insight.overall),
          }),
        }
      }
      case 'engagementTrend':
        return {
          title: t(insight.change > 0 ? 'trend.up' : 'trend.down', {
            pct: Math.round(Math.abs(insight.change) * 100),
          }),
          body: t('trend.body', {
            previous: insight.previous.toLocaleString(),
            current: insight.current.toLocaleString(),
          }),
        }
      case 'topPost':
        return {
          title: t('topPost.title', { multiple: insight.multiple.toFixed(1) }),
          body: t('topPost.body', {
            rate: formatRate(insight.rate),
            overall: formatRate(insight.overall),
          }),
        }
    }
  }

  return (
    <div className={cn(panelClass('flex flex-col'), className)}>
      <PanelHeader look="landing" title={t('title')} />

      {insights.length === 0 ? (
        <p className="flex-1 px-4 py-6 font-sans text-[13px] leading-[1.55] text-ink-muted">
          {t('empty')}
        </p>
      ) : (
        <ul className="flex flex-1 flex-col">
          {insights.map((insight) => {
            const { title, body } = describe(insight)
            return (
              <li
                key={insight.kind}
                className="flex items-center gap-4 border-b border-rule px-4 py-3.5 last:border-b-0"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-sans text-[14px] font-semibold text-ink">{title}</p>
                  <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{body}</p>
                </div>
                <MiniBars values={insight.bars} />
              </li>
            )
          })}
        </ul>
      )}

      <p className={agentPanelClass('rounded-none px-4 py-3 text-[11px] tracking-[0.04em]')}>
        <span className="text-flame">❯</span> {t('footer')}
      </p>
    </div>
  )
}
