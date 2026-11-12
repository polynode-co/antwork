/**
 * Analytics v3 (MgB71 in antwork.pen): the "By account" table, its total row,
 * "Do more of this" on a timing finding, and the overview as it renders.
 * The total row must never add different reach bases, and a reconnect row
 * offers the reconnect rather than a trend.
 */
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/components/posts/dialogs/post-preview-modal', () => ({ PostPreviewModal: () => null }))
jest.mock('@/i18n/routing', () => {
  const R = jest.requireActual('react')
  return { Link: ({ href, children, ...rest }: { href: string; children: unknown }) => R.createElement('a', { href, ...rest }, children) }
})
// next-intl ships ESM jest cannot load; this reads the real message files and
// fills simple `{arg}` placeholders, which is all these assertions need.
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing message ${ns}.${key}`)
      return text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { measured, type MetricCell } from '@/lib/metrics/metric-model'
import type { PerformanceAccount, PerformanceRow } from '@/lib/metrics/performance'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { FollowerAccountSeries } from '@/lib/metrics/follower-series'
import { accountTable, doMoreFindings, outcomeTiles } from '@/lib/metrics/analytics-overview'
import { buildSlotHeatmap } from '@/lib/metrics/analytics-summary'
import { AnalyticsOverview } from '@/components/workspace/analytics/analytics-overview'
import { AccountAnalytics } from '@/components/workspace/analytics/account-analytics'

const days = ['2026-11-09', '2026-11-10']
const pair = (current: (number | null)[], previous: (number | null)[] = current.map(() => null)) => ({ current, previous })

const followers = (accountId: string, current: number): FollowerAccountSeries =>
  ({
    accountId,
    state: 'measured',
    current,
    currentDate: days[1],
    start: current,
    startDate: days[0],
    change: 0,
    collectingSince: null,
    approximate: false,
    points: days.map((date, i) => ({ date, followers: current - 1 + i })),
  }) as unknown as FollowerAccountSeries

const series = (over: Partial<AccountSeries>): AccountSeries => ({
  accountId: 'a',
  platform: 'linkedin',
  followers: null,
  followerGains: pair([null, null]),
  metrics: {},
  exact: null,
  ...over,
})

const account = (over: Partial<PerformanceAccount>): PerformanceAccount => ({
  id: 'a',
  platform: 'linkedin',
  name: 'Nighthawk Pizza',
  handle: 'nighthawkpizza',
  isActive: true,
  postCount: 1,
  ...over,
})

let seq = 0
const row = (over: Partial<PerformanceRow> = {}): PerformanceRow => ({
  postId: `p${++seq}`,
  platform: 'linkedin',
  text: 'post',
  publishedAt: '2026-11-09T10:00:00.000Z',
  accountId: 'li',
  metrics: { likes: measured(1) as MetricCell } as PerformanceRow['metrics'],
  engagement: null,
  rate: null,
  degraded: [],
  ...over,
})

const accounts = [
  account({ id: 'li', platform: 'linkedin', name: 'Nighthawk Pizza' }),
  account({ id: 'x', platform: 'x', name: 'Nighthawk', handle: 'nighthawkpizza' }),
  account({ id: 'fb', platform: 'facebook', name: 'Nighthawk FB', needsReconnect: true }),
]
const seriesList = [
  series({
    accountId: 'li',
    platform: 'linkedin',
    followers: followers('li', 400),
    followerGains: pair([3, 2], [1, 1]),
    metrics: { impressions: pair([500, 500], [300, 300]), likes: pair([10, 5], [4, 4]) },
  }),
  series({
    accountId: 'x',
    platform: 'x',
    followers: followers('x', 100),
    followerGains: pair([-1, null]),
    metrics: { impressions: pair([100, 100]), likes: pair([2, 2]) },
  }),
  series({ accountId: 'tt', platform: 'tiktok', metrics: { impressions: pair([5000, 5000]) } }),
]
const rows = [
  row({ accountId: 'li', text: 'Behind the oven: 4am dough', engagement: 40, rate: 5 }),
  row({ accountId: 'li', text: 'Meet Rosa', engagement: 10, rate: 2 }),
  row({ accountId: 'x', platform: 'x', text: 'Rainy night', engagement: 4, rate: 1 }),
]

describe('accountTable', () => {
  const tiles = outcomeTiles(seriesList, { current: 2, previous: 2 })
  const byId = new Map(seriesList.map((s) => [s.accountId, s]))
  const all = [...accounts, account({ id: 'tt', platform: 'tiktok', name: 'Nighthawk TT', handle: 'nighthawk' })]
  const table = accountTable(all, rows, byId, tiles)

  it('takes the reach total from the tile: one basis, the others named', () => {
    // TikTok views (10,000) outweigh LinkedIn + X impressions (1,200), so
    // the impressions are named as left out, not added.
    expect(table.total.reach).toBe(10000)
    expect(table.total.basis).toBe('views')
    expect(table.total.excluded).toEqual([
      { platform: 'linkedin', basis: 'impressions' },
      { platform: 'x', basis: 'impressions' },
    ])
    const li = table.rows.find((r) => r.accountId === 'li')!
    expect(li.reach).toEqual({ value: 1000, basis: 'impressions', counted: false })
  })

  it('reads each account’s followers, net change, engagement and best post', () => {
    const li = table.rows.find((r) => r.accountId === 'li')!
    expect(li).toMatchObject({ followers: 400, net: 5, engagement: 15, posts: 2, bestPostId: rows[0].postId })
    const x = table.rows.find((r) => r.accountId === 'x')!
    expect(x).toMatchObject({ followers: 100, net: -1, posts: 1 })
  })

  it('totals followers, posts and the measured count, and flags the reconnect', () => {
    expect(table.total).toMatchObject({ followers: 500, net: 4, posts: 3, measured: 3, accounts: 4 })
    expect(table.rows.find((r) => r.accountId === 'fb')!.status).toBe('reconnect')
    expect(table.rows.find((r) => r.accountId === 'fb')!.followers).toBeNull()
  })
})

describe('doMoreFindings on a timing finding', () => {
  it('starts "Draft one like it" from the slot’s best post', () => {
    const at = '2026-11-06T17:00:00'
    const slotRows = [row({ publishedAt: at, rate: 3 }), row({ publishedAt: at, rate: 9 }), row({ publishedAt: '2026-11-04T09:00:00', rate: 20 })]
    const weekday = new Date(at).getDay()
    const findings = doMoreFindings(
      null,
      [{ kind: 'bestSlot', weekday, bandKey: '16', rate: 6, posts: 2, overall: 4, bars: [] }],
      slotRows,
    )
    expect(findings[0]).toMatchObject({ kind: 'insight', postId: slotRows[1].postId })
  })
})

describe('AnalyticsOverview', () => {
  const twoAccountSeries = seriesList.slice(0, 2)
  const tiles = outcomeTiles(twoAccountSeries, { current: 2, previous: 2 })
  const html = renderToStaticMarkup(
    <AnalyticsOverview
      tiles={tiles}
      accounts={accounts}
      seriesById={new Map(twoAccountSeries.map((s) => [s.accountId, s]))}
      rows={rows}
      days={days}
      heatmap={buildSlotHeatmap(rows)}
      findings={[]}
      workspaceId="ws"
      onSelect={() => {}}
    />,
  )

  it('draws the four tiles with their earlier figure, engagement charted first', () => {
    for (const label of ['Followers', 'Reach', 'Engagement', 'Saves &amp; shares']) expect(html).toContain(label)
    expect(html).toContain('Engagement per day')
    expect(html).toContain('2 of 3 accounts counted')
  })

  it('totals the table and offers a reconnect on the expired account', () => {
    expect(html).toContain('All accounts')
    expect(html).toContain('2 of 3 measured')
    expect(html).toContain('Reconnect to see stats')
    expect(html).toContain('href="/workspace/ws/connections"')
  })

  it('lists the top posts and the timing grid', () => {
    expect(html).toContain('Top posts by engagement')
    expect(html).toContain('Behind the oven: 4am dough')
    expect(html).toContain('When posts did best')
  })
})

describe('AccountAnalytics', () => {
  it('draws a LinkedIn page in its own layout: key metric, tiles, per-day chart', () => {
    const html = renderToStaticMarkup(
      <AccountAnalytics
        account={account({ id: 'li', platform: 'linkedin', accountType: 'organization' })}
        rows={rows.filter((r) => r.accountId === 'li')}
        series={seriesList[0]}
        previous={null}
        days={days}
        span={2}
        workspaceId="ws"
      />,
    )
    expect(html).toContain('Engagement per day')
    expect(html).toContain('Impressions')
    expect(html).toContain('When posts did best')
    expect(html).toContain('Not reported for LinkedIn company pages')
  })
})
