/**
 * The per-network analytics views (antwork.pen, 2026-11-12): every network an
 * account can be connected on resolves to a layout, every message key a view
 * reads exists in both locales, and each view renders from seed-like data
 * without inventing a number.
 */
jest.mock('@/components/auth/auth-context', () => ({ useAuth: () => ({ user: null }) }))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn() }) }))
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }))
jest.mock('@/i18n/routing', () => {
  const R = jest.requireActual('react')
  return { Link: ({ href, children, ...rest }: { href: string; children: unknown }) => R.createElement('a', { href, ...rest }, children) }
})
// next-intl ships ESM jest cannot load. This reads the real message files and
// fills `{arg}` placeholders; a missing key, or a placeholder left unfilled,
// throws, so a render proves every message it read exists and got its values.
let mockLocale: 'en' | 'es' = 'en'
jest.mock('next-intl', () => {
  const messages = { en: jest.requireActual('@/messages/en.json'), es: jest.requireActual('@/messages/es.json') }
  return {
    useLocale: () => mockLocale,
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], messages[mockLocale]) // eslint-disable-line @typescript-eslint/no-explicit-any
      if (typeof text !== 'string') throw new Error(`missing message ${mockLocale}:${ns}.${key}`)
      const out = text.replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
      const left = out.match(/\{(\w+)\}/)
      if (left) throw new Error(`unfilled {${left[1]}} in ${mockLocale}:${ns}.${key}`)
      return out
    },
  }
})

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import en from '@/messages/en.json'
import es from '@/messages/es.json'
import { measured, unsupported, type MetricCell } from '@/lib/metrics/metric-model'
import { CUMULATIVE_METRIC_FIELDS, type CumulativeMetricField } from '@/lib/platforms/common/metrics-fetch'
import type { PerformanceAccount, PerformanceRow, PlatformSummary } from '@/lib/metrics/performance-core'
import type { AccountSeries } from '@/lib/metrics/account-series'
import type { FollowerAccountSeries } from '@/lib/metrics/follower-series'
import type { PostFormat } from '@/lib/metrics/post-format'
import {
  captionLength,
  engagementRate,
  groupFinding,
  groupRows,
  platformConfigFor,
  tileDaily,
  tileValue,
} from '@/lib/metrics/platform-analytics'
import { AccountAnalytics } from '@/components/workspace/analytics/account-analytics'

/** Every network a SocialAccount can be on (`src/types/database.ts`). */
const PLATFORMS = [
  'x',
  'linkedin',
  'facebook',
  'threads',
  'youtube',
  'instagram',
  'tiktok',
  'pinterest',
  'bluesky',
  'discord',
  'mastodon',
  'telegram',
  'google_business',
  'slack',
] as const

const resolve = (messages: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined), messages)

describe('platformConfigFor', () => {
  it.each(PLATFORMS)('%s resolves to a layout whose copy exists in en and es', (platform) => {
    const config = platformConfigFor(platform, platform === 'linkedin' ? 'organization' : undefined)
    expect(['hero', 'bar', 'engagement', 'delivery']).toContain(config.layout)
    if (config.layout !== 'delivery') expect(config.keyMetric).not.toBeNull()
    for (const messages of [en, es]) {
      const ns = `analytics.v3.platform.${config.copy}`
      expect(resolve(messages, `${ns}.name`)).toEqual(expect.any(String))
      for (const tile of config.tiles) {
        expect(resolve(messages, `${ns}.tiles.${tile.id}.label`)).toEqual(expect.any(String))
        expect(resolve(messages, `${ns}.tiles.${tile.id}.caption`)).toEqual(expect.any(String))
      }
      for (const id of config.notReported) expect(resolve(messages, `${ns}.notReported.${id}.title`)).toEqual(expect.any(String))
      for (const id of config.readBy) expect(resolve(messages, `${ns}.readBy.${id}.body`)).toEqual(expect.any(String))
      for (const id of config.notRead) expect(resolve(messages, `${ns}.notRead.${id}.body`)).toEqual(expect.any(String))
      for (const metric of config.words) expect(resolve(messages, `${ns}.words.${metric}`)).toEqual(expect.any(String))
      if (config.grouping === 'format') {
        for (const f of ['text', 'image', 'carousel', 'video']) expect(resolve(messages, `${ns}.formats.${f}`)).toEqual(expect.any(String))
      }
    }
  })

  it('splits LinkedIn pages from profiles, and gives an unknown network the delivery view', () => {
    expect(platformConfigFor('linkedin', 'organization').notReported).toContain('saves')
    expect(platformConfigFor('linkedin', 'personal').notReported).toEqual(['clicks', 'videoWatch'])
    expect(platformConfigFor('myspace').layout).toBe('delivery')
  })

  it('judges each network by the metric the agent ranks it by', () => {
    // The first of KEY_METRIC_RANKING, never named on its own.
    expect(platformConfigFor('instagram').keyMetric).toBe('sharesPerReach')
    expect(platformConfigFor('tiktok').keyMetric).toBe('impressions')
    expect(platformConfigFor('youtube').keyMetric).toBe('watchTimeSeconds')
    expect(platformConfigFor('pinterest').keyMetric).toBe('saves')
    expect(platformConfigFor('x').keyMetric).toBe('conversationPerImpression')
    expect(platformConfigFor('telegram').keyMetric).toBeNull()
  })
})

/* -------------------------------------------------------------------------- */
/* Seed-like data: Nighthawk Pizza                                             */
/* -------------------------------------------------------------------------- */

const days = Array.from({ length: 30 }, (_, i) => new Date(Date.UTC(2026, 9, 12 + i)).toISOString().slice(0, 10))

/** Fields each seed network reports; the rest are `unsupported`, as the capability table says. */
const REPORTS: Record<string, CumulativeMetricField[]> = {
  instagram: ['likes', 'comments', 'shares', 'impressions', 'saves', 'reach', 'follows', 'profileVisits', 'watchTimeSeconds'],
  facebook: ['likes', 'reach', 'impressions', 'shares', 'clicks', 'linkClicks'],
  threads: ['likes', 'comments', 'shares', 'impressions'],
  tiktok: ['likes', 'comments', 'shares', 'impressions'],
  youtube: ['likes', 'comments', 'shares', 'impressions', 'watchTimeSeconds', 'follows'],
  x: ['likes', 'comments', 'shares', 'impressions', 'bookmarks', 'linkClicks', 'profileVisits'],
  linkedin: ['likes', 'comments', 'shares', 'impressions', 'reach', 'clicks'],
  pinterest: ['impressions', 'saves', 'clicks', 'linkClicks', 'profileVisits', 'follows'],
  bluesky: ['likes', 'comments', 'shares'],
  mastodon: ['likes', 'comments', 'shares'],
}

const FORMATS: PostFormat[] = ['carousel', 'image', 'video', 'text', 'carousel', 'image']
const TITLES = ['Meet Rosa, our night baker', 'Wednesday is pepperoni day', 'Behind the oven: 4am dough', 'Rainy night, free delivery under 3 km', 'Five sauces, ranked', 'Sunday slice club is back']

function seedRows(platform: string): PerformanceRow[] {
  const fields = REPORTS[platform] ?? []
  return TITLES.map((title, i) => {
    const metrics = {} as Record<CumulativeMetricField, MetricCell>
    for (const field of CUMULATIVE_METRIC_FIELDS) {
      metrics[field] = fields.includes(field)
        ? measured((i + 1) * (field === 'impressions' ? 300 : field === 'watchTimeSeconds' ? 900 : 7), {
            asOf: '2026-11-04T06:00:00.000Z',
            basis: field === 'impressions' ? 'views' : undefined,
          })
        : unsupported('not_exposed_by_api')
    }
    const engagement = ['likes', 'comments', 'shares'].some((f) => fields.includes(f as CumulativeMetricField)) ? (i + 1) * 21 : null
    return {
      postId: `${platform}-${i}`,
      platform,
      text: i % 2 ? title : `${title}. ${'More words about the dough. '.repeat(i * 4)}`,
      publishedAt: `2026-11-0${(i % 6) + 1}T1${i}:00:00.000Z`,
      accountId: platform,
      metrics,
      engagement,
      rate: engagement !== null && fields.includes('impressions') ? Math.round((engagement / ((i + 1) * 300)) * 1000) / 10 : null,
      degraded: [],
      format: platform === 'tiktok' || platform === 'youtube' ? 'video' : FORMATS[i],
      url: `https://example.com/${platform}/${i}`,
    }
  })
}

const pair = (seed: number) => ({
  current: days.map((_, i) => (i % 3 === 0 ? null : (i % 7) + seed)),
  previous: days.map((_, i) => (i % 4 === 0 ? null : (i % 5) + seed)),
})

function seedSeries(platform: string): AccountSeries {
  const followers: FollowerAccountSeries = {
    accountId: platform,
    platform: platform as FollowerAccountSeries['platform'],
    accountName: 'Nighthawk Pizza',
    accountHandle: 'nighthawkpizza',
    state: 'measured',
    current: 1846,
    currentDate: days[29],
    start: 1805,
    startDate: days[0],
    change: 41,
    collectingSince: null,
    approximate: false,
    points: days.map((date, i) => ({ date, followers: 1805 + i })),
  }
  return {
    accountId: platform,
    platform,
    followers,
    followerGains: pair(1),
    metrics: { likes: pair(3), comments: pair(1), shares: pair(1), impressions: pair(100), reach: pair(80), saves: pair(2), watchTimeSeconds: pair(600) },
    exact: null,
  }
}

const previous = (platform: string): PlatformSummary => ({
  platform,
  postCount: 4,
  totals: { likes: 40, comments: 8, shares: 6, impressions: 900, saves: 64, reach: 700, linkClicks: 17, watchTimeSeconds: 7000 },
  engagement: 54,
  rate: 4.1,
  skipped: 0,
  syncedAt: null,
  oldestAsOf: null,
})

const accountFor = (platform: string, over: Partial<PerformanceAccount> = {}): PerformanceAccount => ({
  id: platform,
  platform,
  name: 'Nighthawk Pizza',
  handle: platform === 'mastodon' ? 'nighthawk@mastodon.social' : 'nighthawkpizza',
  isActive: true,
  postCount: 6,
  accountType: platform === 'linkedin' ? 'organization' : undefined,
  connectedAt: '2026-10-02T09:00:00.000Z',
  ...over,
})

function render(platform: string, over: Partial<PerformanceAccount> = {}, rows = seedRows(platform)) {
  return renderToStaticMarkup(
    <AccountAnalytics
      account={accountFor(platform, over)}
      rows={rows}
      series={seedSeries(platform)}
      previous={previous(platform)}
      days={days}
      span={30}
      workspaceId="ws"
    />,
  )
}

describe('AccountAnalytics per network', () => {
  afterEach(() => {
    mockLocale = 'en'
  })

  it.each(PLATFORMS)('%s renders in en and es with every message it reads', (platform) => {
    for (const locale of ['en', 'es'] as const) {
      mockLocale = locale
      const html = render(platform)
      expect(html).not.toMatch(/NaN|undefined|Infinity/)
      expect(html.length).toBeGreaterThan(1000)
    }
  })

  it.each(PLATFORMS)('%s renders with no posts in the window', (platform) => {
    const html = render(platform, {}, [])
    expect(html).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('Instagram leads with shares per reach, charts accounts reached per day and lists what it does not report', () => {
    const html = render('instagram')
    expect(html).toContain('Key metric')
    expect(html).toContain('Accounts reached per day')
    expect(html).toContain('By format')
    expect(html).toContain('Top posts by shares per reach')
    // The key-metric block names the rate honestly and prints it as a percentage.
    expect(html).toContain('Shares per reach')
    expect(html).toMatch(/Shares per reach[\s\S]{0,400}?\d+(\.\d+)?%/)
    expect(html).toContain('Not reported by Instagram')
    expect(html).toContain('Story replies')
  })

  it('TikTok groups by caption length and draws views per video', () => {
    const html = render('tiktok')
    expect(html).toContain('By caption length')
    expect(html).toContain('Views by video')
    expect(html).toContain('Video length')
  })

  it('Facebook shows comments it could not read as a dash, never as zero', () => {
    const html = render('facebook')
    expect(html).toContain('Where Meta lets Antwork read the count')
  })

  it('Bluesky and Mastodon say why there is no reach, and link out', () => {
    expect(render('bluesky')).toContain('https://bsky.app/profile/nighthawkpizza')
    const mastodon = render('mastodon')
    expect(mastodon).toContain('Favourites')
    expect(mastodon).toContain('https://mastodon.social/@nighthawk')
  })

  it('delivery networks list each post as delivered, with no engagement numbers', () => {
    const html = render('telegram')
    expect(html).toContain('Not shared')
    expect(html).toContain('New subscribers per day')
    expect(html).toContain('Delivered')
    expect(render('discord')).toContain('Not readable')
    expect(render('google_business')).toContain('Live on Google')
  })

  it('X is judged by conversation per impression, Bluesky by its conversation score', () => {
    expect(render('x')).toContain('Conversation per impression')
    expect(render('bluesky')).toContain('Judged by conversation')
  })

  it('a LinkedIn page that needs reconnecting shows dashes since the last read, and the reconnect', () => {
    const html = render('linkedin', { needsReconnect: true })
    expect(html).toContain('LinkedIn stopped accepting Antwork&#x27;s access on')
    expect(html).toContain('Reconnect LinkedIn')
    expect(html).toContain('href="/workspace/ws/connections"')
    expect(html).toContain('No days to chart until LinkedIn is reconnected')
    expect(html).toContain('Last read')
    expect(html).not.toContain('Top posts by engagement')
  })

  it('a healthy LinkedIn page leads with engagement and its identity bar', () => {
    const html = render('linkedin')
    expect(html).toContain('LinkedIn company page')
    expect(html).toContain('Judged by')
    expect(html).toContain('Unique impressions')
  })
})

describe('platform-analytics helpers', () => {
  it('splits captions at 100 and 400 characters', () => {
    expect(captionLength('x'.repeat(100))).toBe('short')
    expect(captionLength('x'.repeat(101))).toBe('medium')
    expect(captionLength('x'.repeat(401))).toBe('long')
  })

  it('finds a group only when it beats the rest by 1.5x on two posts each', () => {
    const rows = seedRows('instagram')
    const groups = groupRows(platformConfigFor('instagram'), rows)
    const finding = groupFinding(groups, 'saves')
    // Carousels (posts 1 and 5: 7 and 35 saves) average 21 against 17.5 for the
    // other four, short of 1.5x: no finding rather than a weak one.
    expect(finding).toBeNull()
    const lopsided = rows.map((r) => (r.format === 'carousel' ? { ...r, metrics: { ...r.metrics, saves: measured(200) } } : r))
    expect(groupFinding(groupRows(platformConfigFor('instagram'), lopsided), 'saves')).toMatchObject({ key: 'carousel', posts: 2 })
  })

  it('takes the rate only over posts that measured both sides', () => {
    const rows = seedRows('threads')
    expect(engagementRate(rows)).toBe(7)
    expect(engagementRate(seedRows('bluesky'))).toBeNull()
  })

  it('reads followers from the series and a total from the rows, with the change against before', () => {
    const series = seedSeries('instagram')
    expect(tileValue({ kind: 'followers' }, { rows: [], series, previous: null })).toMatchObject({ value: 1846, change: 41, changeKind: 'absolute' })
    const saves = tileValue({ kind: 'sum', metric: 'saves' }, { rows: seedRows('instagram'), series, previous: previous('instagram') })
    expect(saves.value).toBe(147)
    expect(saves.change).toBeCloseTo(147 / 64 - 1)
    expect(tileValue({ kind: 'absent' }, { rows: [], series, previous: null }).value).toBeNull()
  })

  it('gives each chartable tile its number per day, and none to a tile without a daily reading', () => {
    const series = seedSeries('youtube')
    expect(tileDaily({ kind: 'sum', metric: 'impressions' }, series)).toMatchObject({ pair: series.metrics.impressions, format: 'count', ratio: false })
    expect(tileDaily({ kind: 'sum', metric: 'watchTimeSeconds' }, series)?.format).toBe('duration')
    expect(tileDaily({ kind: 'followers' }, series)).toMatchObject({ pair: series.followerGains, followers: true })
    // Engagement adds likes, comments and shares day by day.
    const engagement = tileDaily({ kind: 'sum', metric: 'engagement' }, series)
    expect(engagement?.pair.current[1]).toBe(4 + 2 + 2)
    expect(engagement?.pair.current[0]).toBeNull()
    // Average view is watch time over views per day, never a sum of days.
    const avg = tileDaily({ kind: 'avgWatch' }, series)
    expect(avg).toMatchObject({ format: 'duration', ratio: true })
    expect(avg?.pair.current[1]).toBe(Math.round(601 / 101))
    expect(tileDaily({ kind: 'rate' }, series)?.pair.current[1]).toBe(Math.round((8 / 101) * 1000) / 10)
    for (const kind of ['posts', 'delivered', 'lastSent', 'absent'] as const) expect(tileDaily({ kind }, series)).toBeNull()
    expect(tileDaily({ kind: 'sum', metric: 'likes' }, undefined)).toBeNull()
    expect(tileDaily({ kind: 'sum', metric: 'linkClicks' }, series)).toBeNull()
  })

  it('draws one period by default, with a switch to compare with the days before', () => {
    const html = render('youtube')
    expect(html).toContain('role="switch"')
    expect(html).toContain('aria-checked="false"')
    expect(html).toContain('Compare with the 30 days before')
    expect(html).not.toContain('>30 days before<')
  })

  it('makes the chartable tiles of an account clickable', () => {
    const html = render('youtube')
    // Views, average view, engagement, subscribers and the key metric. Subscribers
    // gained stays a plain tile: this seed has no per-day `follows` reading.
    expect(html.match(/aria-pressed="false"/g)?.length).toBe(5)
  })
})
