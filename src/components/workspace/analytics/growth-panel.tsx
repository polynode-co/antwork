'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { PerformanceRow } from '@/lib/metrics/performance-core'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { SharedTrait } from '@/lib/metrics/post-traits'
import { followerGrowth, growthDrivers, type FollowerCount } from '@/lib/metrics/growth-drivers'
import { AnalyticsPanel, PlatformLogo, useShortDate } from './analytics-ui'

type Account = { id: string; platform: string; accountName?: string; accountHandle?: string }

/** The formats `analytics.v2.format` names. */
const FORMATS = new Set(['text', 'image', 'carousel', 'video'])

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * "What brought followers": the same `growth` and `growth.days` findings
 * `get_performance` returns, computed here from what the page already loaded
 * (the window's posts and each account's follower counts), so it costs no
 * extra read. Per post where the platform reports follows; per stretch between
 * two follower counts on every other platform, labelled as coincidence rather
 * than cause.
 */
export function GrowthPanel({
  rows,
  series,
  accounts,
  onSelect,
}: {
  rows: PerformanceRow[]
  series: Map<string, AccountSeries>
  accounts: Account[]
  onSelect?: (accountId: string) => void
}) {
  const t = useTranslations('analytics.v2.growth')
  const tFormat = useTranslations('analytics.v2.format')
  const locale = useLocale()
  const shortDate = useShortDate()
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone, [])

  const perPost = React.useMemo(() => followerGrowth(rows, timeZone), [rows, timeZone])
  const drivers = React.useMemo(() => {
    const counts: FollowerCount[] = []
    for (const a of accounts) {
      for (const p of series.get(a.id)?.followers?.points ?? []) {
        counts.push({ accountId: a.id, date: p.date, followers: p.followers, platform: a.platform, accountName: a.accountName ?? null })
      }
    }
    return growthDrivers(counts, rows, timeZone)
  }, [accounts, series, rows, timeZone])

  const nameOf = (id: string) => {
    const a = accounts.find((x) => x.id === id)
    return a?.accountName || a?.accountHandle || (a ? getPlatformDisplayName(a.platform) : '')
  }
  const signed = (n: number) => `${n > 0 ? '+' : ''}${n.toLocaleString(locale)}`
  const weekday = (english: string) => {
    const i = WEEKDAYS.indexOf(english)
    // 2024-01-01 was a Monday.
    return i < 0 ? english : new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: 'long', timeZone: 'UTC' })
  }
  const trait = (s: SharedTrait) => {
    switch (s.trait) {
      case 'format':
        return FORMATS.has(s.value) ? tFormat(s.value as 'text') : s.value
      case 'platform':
        return getPlatformDisplayName(s.value)
      case 'weekday':
        return weekday(s.value)
      case 'length':
        return t(`length.${s.value.split(' ')[0]}`)
      case 'hashtags':
        return t(s.value === 'with hashtags' ? 'hashtagsWith' : 'hashtagsWithout')
      default:
        return s.value
    }
  }

  const withSplit = drivers.accounts.filter((a) => a.intervals >= drivers.needed)
  const withBest = drivers.accounts.filter((a) => a.best.length > 0)
  if (perPost.topPosts.length === 0 && withBest.length === 0 && withSplit.length === 0) {
    if (drivers.accounts.length === 0) return null
    return (
      <AnalyticsPanel title={t('title')} note={t('sub')}>
        <p className="px-5 py-4 font-sans text-[13px] text-ink-soft">{t('thin', { needed: drivers.needed })}</p>
      </AnalyticsPanel>
    )
  }

  return (
    <AnalyticsPanel title={t('title')} note={t('sub')}>
      <div className="flex flex-col divide-y divide-rule">
        {perPost.topPosts.length > 0 && (
          <div className="flex flex-col gap-2 px-5 py-4">
            <h3 className="font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-soft">{t('perPost')}</h3>
            <ul className="flex flex-col gap-1.5">
              {perPost.topPosts.map((p) => (
                <li key={p.postId} className="flex items-center gap-2 font-sans text-[13px] text-ink">
                  <PlatformLogo platform={p.platform} />
                  <span className="min-w-0 flex-1 truncate">{p.excerpt || t('untitled')}</span>
                  <span className="shrink-0 font-semibold tabular-nums">{t('follows', { count: p.follows })}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {withBest.slice(0, 6).map((a) => (
          <div key={a.accountId} className="flex flex-col gap-2 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              {a.platform && <PlatformLogo platform={a.platform} />}
              <button
                type="button"
                onClick={() => onSelect?.(a.accountId)}
                className="font-sans text-[13.5px] font-semibold text-ink hover:text-flame"
              >
                {nameOf(a.accountId)}
              </button>
              {a.intervals >= drivers.needed && a.withPosts.perDay !== null && a.withoutPosts.perDay !== null && (
                <span className="font-sans text-[12.5px] text-ink-soft">
                  {t('split', { withPosts: signed(a.withPosts.perDay), withoutPosts: signed(a.withoutPosts.perDay) })}
                </span>
              )}
            </div>
            <ul className="flex flex-col gap-1.5">
              {a.best.map((i) => (
                <li key={i.from} className="flex flex-col gap-0.5 font-sans text-[13px] text-ink">
                  <span>
                    <span className="font-semibold tabular-nums">{signed(i.gain)}</span>{' '}
                    <span className="text-ink-soft">
                      {i.days === 1 ? t('onDay', { date: shortDate(i.from) }) : t('between', { from: shortDate(i.from), to: shortDate(i.to) })}
                    </span>
                  </span>
                  <span className="truncate text-ink-soft">
                    {i.posts.length === 0
                      ? t('noPosts')
                      : i.posts.slice(0, 2).map((p) => `“${p.excerpt || t('untitled')}”`).join(' · ') +
                        (i.posts.length > 2 ? ` ${t('more', { count: i.posts.length - 2 })}` : '')}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}

        {drivers.sharedTraits.length > 0 && (
          <p className="px-5 py-4 font-sans text-[13px] text-ink">
            {t('traits', { traits: drivers.sharedTraits.slice(0, 3).map(trait).join(', ') })}
          </p>
        )}

        {perPost.notMeasuredOn.length > 0 && perPost.topPosts.length > 0 && (
          <p className="px-5 py-3 font-sans text-[12px] text-ink-soft">
            {t('notMeasuredOn', { networks: perPost.notMeasuredOn.map(getPlatformDisplayName).join(', ') })}
          </p>
        )}
      </div>
    </AnalyticsPanel>
  )
}
