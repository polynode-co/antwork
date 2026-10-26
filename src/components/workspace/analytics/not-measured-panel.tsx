'use client'

import * as React from 'react'
import { useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { Gap } from '@/lib/metrics/analytics-overview'
import type { PerformanceAccount } from '@/lib/metrics/performance'
import { accountTabLabel } from './account-tabs'
import { AnalyticsPanel, PlatformLogo, useMetricLabel } from './analytics-ui'

/**
 * Everything the page cannot show yet and why, from the states the metric
 * cells and follower counts actually carry: a permission not granted yet, a
 * scope the token lacks, a count the platform does not share, a token that
 * needs reconnecting. The footer is the page's one promise about dashes.
 */
export function NotMeasuredPanel({
  gaps,
  accounts,
  className,
}: {
  gaps: Gap[]
  accounts: PerformanceAccount[]
  className?: string
}) {
  const t = useTranslations('analytics.v2.gaps')
  const label = useMetricLabel()

  const describe = (gap: Gap): { title: string; body: string } => {
    const platform = getPlatformDisplayName(gap.platform)
    const account = accounts.find((a) => a.id === gap.accountId)
    const handle = account ? accountTabLabel(account) : platform
    const fields = gap.fields
      .slice(0, 3)
      .map((f) => label(f, f === 'impressions' && (gap.platform === 'instagram' || gap.platform === 'threads') ? 'views' : undefined, true))
      .join(', ')
    switch (gap.kind) {
      case 'metaReview':
        return { title: t('metaReview.title', { platform, fields }), body: t('metaReview.body') }
      case 'tiktokScope':
        return { title: t('tiktokScope.title'), body: t('tiktokScope.body') }
      case 'facebookInsights':
        return { title: handle, body: t('facebookInsights.body') }
      case 'youtubeScope':
        return { title: t('youtubeScope.title', { fields }), body: t('youtubeScope.body') }
      case 'followersUnsupported':
        return {
          title: t(gap.platform === 'linkedin' ? 'followersUnsupported.titleLinkedin' : 'followersUnsupported.title', { handle }),
          body: t('followersUnsupported.body', { platform }),
        }
      case 'followersReview':
        return { title: t('followersReview.title', { platform }), body: t('followersReview.body', { platform }) }
      case 'reconnect':
        return { title: handle, body: t('reconnect.body') }
    }
  }

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')} className={className}>
      {gaps.length === 0 ? (
        <p className="flex-1 px-[18px] py-5 font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('none')}</p>
      ) : (
        <ul className="flex flex-1 flex-col">
          {gaps.map((gap) => {
            const { title, body } = describe(gap)
            return (
              <li key={`${gap.kind}:${gap.accountId}`} className="flex gap-3 border-b border-rule px-[18px] py-3.5 last:border-b-0">
                <span className="pt-0.5">
                  <PlatformLogo platform={gap.platform} size={16} />
                </span>
                <span className="flex min-w-0 flex-col gap-[3px]">
                  <span className="font-sans text-[13px] font-semibold text-ink">{title}</span>
                  <span className="font-sans text-[12px] leading-[1.45] text-ink-soft">{body}</span>
                </span>
              </li>
            )
          })}
        </ul>
      )}
      <p className="border-t border-rule bg-band px-[18px] py-3 font-sans text-[11.5px] text-ink-muted">{t('foot')}</p>
    </AnalyticsPanel>
  )
}
