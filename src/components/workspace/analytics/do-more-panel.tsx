'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { formatRate, TIME_BANDS } from '@/lib/metrics/analytics-summary'
import type { Finding } from '@/lib/metrics/analytics-overview'
import { AnalyticsPanel, keyMetricBasis, reuseHref, useCompact, useMetricLabel } from './analytics-ui'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/**
 * Up to three findings worth repeating, each ending in the one action that
 * repeats it: a new draft seeded from the post that proves the point, or the
 * calendar for a timing finding. Every sentence compares numbers shown
 * elsewhere on the page; see `doMoreFindings` and `deriveInsights`.
 */
export function DoMorePanel({
  findings,
  workspaceId,
  layout = 'column',
  note,
  className,
}: {
  findings: Finding[]
  workspaceId: string
  /** `row`: the findings side by side, for a full-width band (Home). */
  layout?: 'column' | 'row'
  /** Replaces the panel's sub line. */
  note?: string
  className?: string
}) {
  const t = useTranslations('analytics.v2.next')
  const tFormat = useTranslations('analytics.v2.formatPlural')
  const tDay = useTranslations('analytics.heatmap.dayLong')
  const fmt = useCompact()
  const label = useMetricLabel()

  const describe = (f: Finding): { title: string; body: string; cta: string; href: string | null } => {
    if (f.kind === 'format') {
      const { finding } = f
      const metric = label(finding.metric, keyMetricBasis(finding.platform, finding.metric), true)
      return {
        title: t('format.title', {
          format: tFormat(finding.format),
          multiple: finding.multiple.toFixed(1),
          metric,
        }),
        body: t('format.body', {
          count: finding.posts,
          format: tFormat(finding.format),
          network: getPlatformDisplayName(finding.platform),
          average: fmt(finding.average, finding.metric),
          other: fmt(finding.otherAverage, finding.metric),
          metric,
        }),
        cta: t('draftLikeIt'),
        href: reuseHref(workspaceId, finding.bestPostId),
      }
    }
    const { insight, postId } = f
    const draft = postId ? reuseHref(workspaceId, postId) : null
    switch (insight.kind) {
      case 'bestNetwork':
        return {
          title: t('bestNetwork.title', { network: getPlatformDisplayName(insight.platform) }),
          body: t('bestNetwork.body', {
            rate: formatRate(insight.rate),
            count: insight.posts,
            other: getPlatformDisplayName(insight.runnerUp.platform),
            otherRate: formatRate(insight.runnerUp.rate),
          }),
          cta: t('draftLikeIt'),
          href: draft,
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
            count: insight.posts,
            overall: formatRate(insight.overall),
          }),
          cta: t('planWeek'),
          href: `/workspace/${workspaceId}/calendar`,
        }
      }
      case 'topPost':
        return {
          title: t('topPost.title', { multiple: insight.multiple.toFixed(1) }),
          body: t('topPost.body', { rate: formatRate(insight.rate), overall: formatRate(insight.overall) }),
          cta: t('draftLikeIt'),
          href: draft,
        }
      case 'engagementTrend':
        return {
          title: t(insight.change > 0 ? 'trend.up' : 'trend.down', { pct: Math.round(Math.abs(insight.change) * 100) }),
          body: t('trend.body', { current: fmt(insight.current), previous: fmt(insight.previous) }),
          cta: t('seePosts'),
          href: `/workspace/${workspaceId}/posts`,
        }
    }
  }

  return (
    <AnalyticsPanel title={t('title')} note={note ?? t('sub')} className={className}>
      {findings.length === 0 ? (
        <p className="flex-1 px-[18px] py-6 font-sans text-[13px] leading-[1.55] text-ink-muted">{t('empty')}</p>
      ) : (
        <ol className={layout === 'row' ? 'grid flex-1 grid-cols-1 md:grid-cols-3' : 'flex flex-1 flex-col'}>
          {findings.map((finding, i) => {
            const { title, body, cta, href } = describe(finding)
            return (
              <li
                key={i}
                className={
                  layout === 'row'
                    ? 'flex flex-col gap-1.5 border-b border-rule px-[18px] py-4 last:border-b-0 md:border-b-0 md:border-r md:last:border-r-0'
                    : 'flex flex-col gap-1.5 border-b border-rule px-[18px] py-4 last:border-b-0'
                }
              >
                <div className="flex items-baseline gap-2">
                  <span className="font-mono text-[10.5px] text-flame tabular-nums">{String(i + 1).padStart(2, '0')}</span>
                  <p className="font-sans text-[14px] font-semibold text-ink">{title}</p>
                </div>
                <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{body}</p>
                {href && (
                  <Link
                    href={href as never}
                    className="mt-1 inline-flex items-center gap-1.5 self-start border border-ink px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink transition-colors hover:bg-ink hover:text-paper"
                  >
                    {cta}
                    <ArrowRight size={12} aria-hidden />
                  </Link>
                )}
              </li>
            )
          })}
        </ol>
      )}
      <p className="border-t border-rule bg-band px-[18px] py-3 font-sans text-[11.5px] text-ink-muted">{t('agentNote')}</p>
    </AnalyticsPanel>
  )
}
