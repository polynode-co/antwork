'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { Activity, CalendarClock, Layers, Sparkles, TrendingUp, Trophy, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { flatButtonClass } from '@/components/ui/flat-button'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { formatRate, TIME_BANDS } from '@/lib/metrics/analytics-summary'
import type { Finding } from '@/lib/metrics/analytics-overview'
import { keyMetricBasis, reuseHref, useCompact, useMetricLabel } from './analytics-ui'
import { SectionHead } from './analytics-cards'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const

/**
 * Up to three findings worth repeating, each ending in the one action that
 * repeats it: a new draft seeded from the post that proves the point (for a
 * timing finding, the slot's best post). Every sentence compares numbers shown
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
          // The slot's best post to start from; the calendar when none has a rate.
          cta: draft ? t('draftLikeIt') : t('planWeek'),
          href: draft ?? `/workspace/${workspaceId}/calendar`,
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
    <section className={cn('flex min-w-0 flex-col gap-3', className)}>
      <SectionHead
        title={t('title')}
        note={note ?? t('sub')}
        actions={
          <span className="hidden items-center gap-1.5 font-sans text-[12.5px] text-ink-soft md:flex">
            <Sparkles className="h-[13px] w-[13px] shrink-0 text-flame" aria-hidden />
            {t('agentNote')}
          </span>
        }
      />
      {findings.length === 0 ? (
        <p className="border-y border-rule py-5 font-sans text-[13px] leading-[1.55] text-ink-muted">{t('empty')}</p>
      ) : (
        <ol
          className={cn(
            'grid border-y border-rule',
            layout === 'row' ? 'grid-cols-1 md:grid-cols-3' : 'grid-cols-1',
          )}
        >
          {findings.map((finding, i) => {
            const { title, body, cta, href } = describe(finding)
            const Icon = iconFor(finding)
            return (
              <li
                key={i}
                className={cn(
                  'flex gap-3 border-b border-rule py-4 last:border-b-0',
                  layout === 'row' && 'md:border-b-0 md:border-r md:px-5 md:first:pl-0 md:last:border-r-0 md:last:pr-0',
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-rule bg-white">
                  <Icon className="h-[14px] w-[14px] text-ink-soft" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-sans text-[14px] font-medium text-ink">{title}</p>
                  <p className="font-sans text-[13px] leading-[1.45] text-ink-soft">{body}</p>
                  {href && (
                    <Link href={href as never} className={flatButtonClass(i === 0 ? 'primary' : 'neutral', 'sm', 'mt-2 self-start')}>
                      <Sparkles className="h-3.5 w-3.5" aria-hidden />
                      {cta}
                    </Link>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}

/** The glyph beside a finding: what kind of pattern it is. */
function iconFor(f: Finding): LucideIcon {
  if (f.kind === 'format') return Layers
  switch (f.insight.kind) {
    case 'bestSlot':
      return CalendarClock
    case 'bestNetwork':
      return TrendingUp
    case 'topPost':
      return Trophy
    case 'engagementTrend':
      return Activity
  }
}
