/**
 * The anonymised content benchmarks (#3428): the 30-account floor drops small
 * groups, nothing identifying reaches the output, and the medians are right.
 */
import {
  MIN_ACCOUNTS,
  cadenceBucket,
  computeContentBenchmarks,
  postingCadences,
  formatOf,
  lengthBucket,
  quantile,
  sampleOf,
  type BenchmarkSample,
} from '@/lib/content-benchmarks/engine'
import { computeAndSendContentBenchmarks, eventProperties } from '@/lib/content-benchmarks/server'
import { captureServer } from '@/lib/server-analytics'
import type { ScheduledPost } from '@/types/database'

jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn(async () => undefined) }))

const NOW = new Date('2026-11-26T03:00:00Z')
const SINCE = new Date(NOW.getTime() - 90 * 86_400_000)

function post(over: Partial<ScheduledPost> & { views?: number; likes?: number; reach?: number } = {}): ScheduledPost {
  const { views = 1000, likes = 10, reach, ...rest } = over
  const platform = rest.platform ?? 'linkedin'
  return {
    id: 'post-secret-id',
    workspaceId: 'workspace-secret-id',
    ownerId: 'user-secret-id',
    accountId: 'account-secret-id',
    platform,
    status: 'published',
    scheduledFor: new Date('2026-11-10T09:00:00Z'),
    publishedAt: new Date('2026-11-10T09:00:00Z'),
    content: { text: 'A short post https://secret.example.com/path' },
    platformMetrics: {
      [platform]: {
        metrics: { impressions: views, likes, comments: 0, shares: 0, ...(reach != null ? { reach } : {}) },
        fetchedAt: NOW,
        platformPostId: 'urn:li:share:secret',
      },
    },
    ...rest,
  } as ScheduledPost
}

function sample(accountKey: string, over: Partial<BenchmarkSample> = {}): BenchmarkSample {
  return {
    accountKey,
    platform: 'linkedin',
    format: 'text',
    length: 'under_100',
    hour: 9,
    weekday: 'tue',
    hasMedia: false,
    cadence: null,
    views: 100,
    reach: null,
    engagementRate: 1,
    ...over,
  }
}

const accounts = (n: number, over: (i: number) => Partial<BenchmarkSample> = () => ({})) =>
  Array.from({ length: n }, (_, i) => sample(`acc-${i}`, over(i)))

describe('content benchmarks: account floor', () => {
  it(`drops a group with fewer than ${MIN_ACCOUNTS} distinct accounts, however many posts`, () => {
    // 29 accounts, 10 posts each: 290 posts, still under the floor.
    const samples = accounts(MIN_ACCOUNTS - 1).flatMap((s) => Array.from({ length: 10 }, () => s))
    const result = computeContentBenchmarks(samples)
    expect(result.groups).toEqual([])
    expect(result.dropped).toBeGreaterThan(0)
  })

  it(`publishes a group at exactly ${MIN_ACCOUNTS} accounts`, () => {
    const result = computeContentBenchmarks(accounts(MIN_ACCOUNTS))
    const all = result.groups.find((g) => g.dimension === 'all')
    expect(all?.accounts).toBe(MIN_ACCOUNTS)
  })

  it('drops the small split and keeps the big one in the same run', () => {
    const samples = [
      ...accounts(MIN_ACCOUNTS, () => ({ hour: 9 })),
      ...Array.from({ length: 5 }, (_, i) => sample(`late-${i}`, { hour: 22 })),
    ]
    const hours = computeContentBenchmarks(samples).groups.filter((g) => g.dimension === 'hour')
    expect(hours.map((g) => g.value)).toEqual(['9'])
  })

  it('withholds a metric fewer than the floor reported, and keeps the others', () => {
    const samples = accounts(MIN_ACCOUNTS, (i) => ({ reach: i < 10 ? 500 : null }))
    const all = computeContentBenchmarks(samples).groups.find((g) => g.dimension === 'all')
    expect(all?.views).not.toBeNull()
    expect(all?.reach).toBeNull()
  })
})

describe('content benchmarks: statistics', () => {
  it('interpolates quantiles between closest ranks', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5)
    expect(quantile([1, 2, 3, 4], 0.75)).toBe(3.25)
    expect(quantile([7], 0.75)).toBe(7)
    expect(quantile([], 0.5)).toBeNull()
  })

  it('takes the median and p75 over one vote per account', () => {
    // Account i's views are 10 * (i + 1): 10 ... 300.
    const samples = accounts(MIN_ACCOUNTS, (i) => ({ views: 10 * (i + 1), engagementRate: (i + 1) / 4 }))
    const all = computeContentBenchmarks(samples).groups.find((g) => g.dimension === 'all')
    // Median (150 + 160) / 2; p75 at rank 21.75: 220 + 0.75 * 10 = 227.5 -> 228.
    expect(all?.views).toEqual({ median: 155, p75: 228, accounts: 30 })
    // Rates 0.25 ... 7.5: median 3.875 -> 3.88, p75 5.6875 -> 5.69 at two decimals.
    expect(all?.engagementRate).toEqual({ median: 3.88, p75: 5.69, accounts: 30 })
  })

  it('does not let one prolific account move the median', () => {
    const base = accounts(MIN_ACCOUNTS, (i) => ({ views: 10 * (i + 1) }))
    const flood = Array.from({ length: 500 }, () => sample('acc-0', { views: 1_000_000 }))
    const all = computeContentBenchmarks([...base, ...flood]).groups.find((g) => g.dimension === 'all')
    // acc-0's vote becomes the median of its 501 posts (1,000,000): it moves
    // from the bottom to the top, shifting the median by one rank only.
    expect(all?.views?.median).toBe(165)
    expect(all?.posts).toBe(530)
    expect(all?.accounts).toBe(30)
  })
})

describe('content benchmarks: samples', () => {
  it('reads format, length and media from the post', () => {
    expect(formatOf(post())).toBe('text')
    expect(formatOf(post({ content: { text: 'x', mediaUrls: ['https://s/o/a%2Fb.jpg?alt=media'] } }))).toBe('image')
    expect(formatOf(post({ content: { text: 'x', mediaUrls: ['https://s/o/a%2Fb.mp4?alt=media'] } }))).toBe('video')
    expect(formatOf(post({ content: { text: 'x', mediaUrls: ['https://s/a.jpg', 'https://s/b.jpg'] } }))).toBe('carousel')
    expect(formatOf(post({ content: { text: 'x', mediaUrls: ['https://s/deck.pdf'] } }))).toBe('carousel')
    expect(formatOf(post({ platform: 'tiktok' }))).toBe('video')
    expect(
      formatOf(post({ platform: 'x', platformMetadata: { 'account-secret-id': { threadParts: ['part two'] } } })),
    ).toBe('thread')
    expect(lengthBucket('a'.repeat(99))).toBe('under_100')
    expect(lengthBucket('a'.repeat(100))).toBe('100_299')
    expect(lengthBucket('a'.repeat(1000))).toBe('1000_plus')
  })

  it('splits TikTok photos from TikTok videos, all of them posts with media', () => {
    const tiktok = (mediaUrls: string[], publishId = 'v_pub_file~v2-1.1') =>
      post({
        platform: 'tiktok',
        content: { text: 'x', mediaUrls },
        platformStatus: { tiktok: { status: 'success', postId: '7611', publishId } },
      } as Partial<ScheduledPost>)
    expect(formatOf(tiktok(['https://s/o/a%2Fb.jpg?alt=media']))).toBe('image')
    expect(formatOf(tiktok(['https://s/a.jpg', 'https://s/b.jpg']))).toBe('carousel')
    expect(formatOf(tiktok(['https://s/o/a%2Fb.mp4?alt=media']))).toBe('video')
    expect(formatOf(tiktok(['https://signed/abc']))).toBe('video')
    expect(formatOf(tiktok(['https://signed/abc'], 'p_pub_url~v2.1'))).toBe('image')
    expect(formatOf(post({ platform: 'youtube', content: { text: 'x', mediaUrls: ['https://s/a.jpg'] } }))).toBe('video')
    expect(sampleOf(post({ platform: 'youtube' }), 'UTC', SINCE)).toMatchObject({ format: 'video', hasMedia: true })
  })

  it("reads the hour and weekday in the workspace's time zone", () => {
    // 2026-11-10 09:00 UTC is a Tuesday, 04:00 in New York.
    expect(sampleOf(post(), 'America/New_York', SINCE)).toMatchObject({ hour: 4, weekday: 'tue' })
    expect(sampleOf(post(), 'UTC', SINCE)).toMatchObject({ hour: 9, weekday: 'tue', views: 1000, engagementRate: 1 })
  })

  it('skips posts that say nothing: unpublished, deleted, old, unmeasured', () => {
    expect(sampleOf(post({ status: 'scheduled' }), 'UTC', SINCE)).toBeNull()
    expect(sampleOf(post({ deletedAt: NOW } as Partial<ScheduledPost>), 'UTC', SINCE)).toBeNull()
    expect(sampleOf(post({ publishedAt: new Date('2026-07-01T00:00:00Z') }), 'UTC', SINCE)).toBeNull()
    expect(sampleOf(post({ platformMetrics: {} }), 'UTC', SINCE)).toBeNull()
    expect(sampleOf(post({ views: 0, likes: 0 }), 'UTC', SINCE)).toBeNull()
  })
})

describe('content benchmarks: posting cadence', () => {
  const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000)
  const posts = (n: number, everyDays: number, over: Partial<ScheduledPost> = {}) =>
    Array.from({ length: n }, (_, i) => post({ publishedAt: daysAgo(1 + i * everyDays), ...over }))

  it('buckets posts per week', () => {
    expect(cadenceBucket(0.5)).toBe('under_1')
    expect(cadenceBucket(1)).toBe('1_2')
    expect(cadenceBucket(2.9)).toBe('1_2')
    expect(cadenceBucket(3)).toBe('3_6')
    expect(cadenceBucket(7)).toBe('7_plus')
  })

  it('counts every published post per account and platform, over the weeks since its first', () => {
    const pool = [
      // Every third day, first one 76 days back: bucket 1_2.
      ...posts(26, 3),
      // Every day on another account: bucket 7_plus.
      ...posts(60, 1, { accountId: 'daily' }),
      // Same account, another platform, one post a fortnight.
      ...posts(6, 14, { platform: 'x' }),
      // Ignored: unpublished, deleted, outside the window.
      ...posts(40, 1, { accountId: 'quiet', status: 'scheduled' }),
      post({ accountId: 'quiet', publishedAt: daysAgo(10) }),
      post({ accountId: 'quiet', publishedAt: daysAgo(200) }),
    ]
    const cadences = postingCadences(pool, SINCE, NOW)
    expect(cadences.get('account-secret-id|linkedin')).toBe('1_2')
    expect(cadences.get('daily|linkedin')).toBe('7_plus')
    expect(cadences.get('account-secret-id|x')).toBe('under_1')
    // One post 10 days ago is read over the 28-day floor, not as one in ten days.
    expect(cadences.get('quiet|linkedin')).toBe('under_1')
  })

  it("splits by the account's cadence, and leaves the split out when unknown", () => {
    const cadences = postingCadences(posts(30, 1), SINCE, NOW)
    expect(sampleOf(post(), 'UTC', SINCE, cadences)?.cadence).toBe('7_plus')
    expect(sampleOf(post(), 'UTC', SINCE)?.cadence).toBeNull()

    const groups = computeContentBenchmarks(accounts(MIN_ACCOUNTS, () => ({ cadence: '3_6' }))).groups
    expect(groups.filter((g) => g.dimension === 'cadence').map((g) => g.value)).toEqual(['3_6'])
    const none = computeContentBenchmarks(accounts(MIN_ACCOUNTS)).groups
    expect(none.some((g) => g.dimension === 'cadence')).toBe(false)
  })
})

describe('content benchmarks: no identifiers leave', () => {
  const SECRETS = ['secret', 'acc-', 'workspace', 'user-', 'post-', 'http', 'A short post']
  const ALLOWED_KEYS = new Set([
    'run_date', 'window_days', 'min_accounts', 'platform', 'dimension', 'value', 'accounts', 'posts', 'views_basis',
    'views_median', 'views_p75', 'views_accounts', 'reach_median', 'reach_p75', 'reach_accounts',
    'engagement_rate_median', 'engagement_rate_p75', 'engagement_rate_accounts', '$process_person_profile',
  ])

  it('sends only the allowed properties, with no id, text or URL in them', async () => {
    const pool = [
      {
        timezone: 'Europe/Madrid',
        posts: Array.from({ length: MIN_ACCOUNTS }, (_, i) =>
          post({
            id: `post-secret-${i}`,
            accountId: `acc-secret-${i}`,
            views: 100 * (i + 1),
            reach: 50 * (i + 1),
            content: { text: `Post ${i} https://secret.example.com/${i}`, mediaUrls: [`https://secret.example.com/${i}.jpg`] },
          }),
        ),
      },
    ]
    const run = await computeAndSendContentBenchmarks(pool, NOW)
    expect(run.groups).toBeGreaterThan(0)

    const calls = (captureServer as jest.Mock).mock.calls
    expect(calls).toHaveLength(run.groups)
    const distinctIds = new Set(calls.map((c) => c[0]))
    expect(distinctIds).toEqual(new Set(['antwork-content-benchmarks']))
    for (const [, event, props] of calls) {
      expect(event).toBe('content_benchmark')
      expect(props.$process_person_profile).toBe(false)
      for (const key of Object.keys(props)) expect(ALLOWED_KEYS).toContain(key)
      const serialised = JSON.stringify(props)
      for (const secret of SECRETS) expect(serialised).not.toContain(secret)
    }
  })

  it('flattens a group without adding anything', () => {
    const [group] = computeContentBenchmarks(accounts(MIN_ACCOUNTS)).groups
    const props = eventProperties(group, '2026-11-26')
    for (const key of Object.keys(props)) expect(ALLOWED_KEYS).toContain(key)
    expect(JSON.stringify(props)).not.toContain('acc-')
  })
})
