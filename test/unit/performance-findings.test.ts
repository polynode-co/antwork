/**
 * The findings MCP `get_performance` and `GET /api/v1/analytics/performance?findings=1`
 * return. Every claim is checked against the numbers it is made from, and
 * against its floor.
 */
import {
  MIN_RATED_POSTS,
  bestWindowsFrom,
  compareWindows,
  followerChanges,
  localSlot,
  postAgainToday,
  rankPosts,
  sharedTraits,
  type RankedPost,
} from '@/lib/metrics/performance-findings'
import type { PerformanceRow, PlatformSummary } from '@/lib/metrics/performance-core'
import type { BestTimes } from '@/lib/best-times/engine'

const summary = (over: Partial<PlatformSummary>): PlatformSummary =>
  ({ platform: 'linkedin', postCount: 4, totals: { impressions: 1000 }, engagement: 50, rate: 5, reachBasis: 'impressions', ...over }) as PlatformSummary

const row = (i: number, over: Partial<PerformanceRow> = {}): PerformanceRow =>
  ({
    postId: `p${i}`,
    platform: 'linkedin',
    text: 'hello world',
    publishedAt: '2026-10-20T09:00:00.000Z',
    accountId: 'a1',
    metrics: {},
    engagement: 10,
    rate: i,
    degraded: [],
    format: 'text',
    ...over,
  }) as PerformanceRow

describe('compareWindows', () => {
  it('compares each platform with its own previous window', () => {
    const [li] = compareWindows([summary({})], [summary({ postCount: 2, totals: { impressions: 500 }, engagement: 40, rate: 8 })])
    expect(li.posts).toEqual({ current: 4, previous: 2 })
    expect(li.reach).toEqual({ current: 1000, previous: 500, change: 1, basis: 'impressions' })
    expect(li.engagement.change).toBe(0.25)
    // A rate moves in points, not percent.
    expect(li.rate.changePoints).toBe(-3)
  })

  it('never compares reach across a change of basis', () => {
    const [fb] = compareWindows(
      [summary({ platform: 'facebook', reachBasis: 'views', totals: { impressions: 900 } })],
      [summary({ platform: 'facebook', reachBasis: 'reach', totals: { reach: 300 } })],
    )
    expect(fb.reach).toEqual({ current: 900, previous: null, change: null, basis: 'views' })
  })

  it('a platform with nothing before has no change, not a 100% rise', () => {
    const [x] = compareWindows([summary({ platform: 'x' })], [])
    expect(x.engagement).toEqual({ current: 50, previous: null, change: null })
    expect(x.posts.previous).toBe(0)
  })
})

describe('rankPosts', () => {
  it(`says not enough data under ${MIN_RATED_POSTS} rated posts`, () => {
    const rows = [1, 2, 3, 4, 5].map((i) => row(i)).concat(row(9, { rate: null }))
    expect(rankPosts(rows, 'UTC')).toEqual({ enoughData: false, ratedPosts: 5, needed: MIN_RATED_POSTS })
  })

  it('names the top and bottom three by rate, best first and worst first', () => {
    const ranking = rankPosts([1, 2, 3, 4, 5, 6, 7].map((i) => row(i)), 'UTC')
    if (!ranking.enoughData) throw new Error('expected a ranking')
    expect(ranking.top.map((p) => p.postId)).toEqual(['p7', 'p6', 'p5'])
    expect(ranking.bottom.map((p) => p.postId)).toEqual(['p1', 'p2', 'p3'])
  })

  it('reads the posting slot in the workspace timezone', () => {
    // 09:00 UTC on a Tuesday is 11:00 in Madrid (CEST ended 2026-10-25: this is the 20th).
    expect(localSlot('2026-10-20T09:00:00.000Z', 'Europe/Madrid')).toEqual({ weekday: 'Tuesday', hour: 11 })
    expect(localSlot(null, 'UTC')).toEqual({ weekday: null, hour: null })
  })

  it('counts hashtags and characters from the text', () => {
    const ranking = rankPosts([1, 2, 3, 4, 5, 6].map((i) => row(i, { text: i === 6 ? 'Ship it #buildinpublic #ai' : 'x' })), 'UTC')
    if (!ranking.enoughData) throw new Error('expected a ranking')
    expect(ranking.top[0]).toMatchObject({ hashtags: 2, characters: 26 })
  })
})

describe('sharedTraits', () => {
  const post = (over: Partial<RankedPost>): RankedPost => ({
    postId: 'p',
    platform: 'linkedin',
    accountId: 'a1',
    publishedAt: null,
    rate: 1,
    engagement: 1,
    format: 'text',
    characters: 50,
    hashtags: 0,
    weekday: 'Monday',
    hour: 9,
    excerpt: '',
    ...over,
  })

  it('keeps a trait most top posts share and fewer bottom posts do', () => {
    const top = [post({ format: 'video' }), post({ format: 'video' }), post({ format: 'image' })]
    const bottom = [post({}), post({}), post({ format: 'video' })]
    const traits = sharedTraits(top, bottom)
    expect(traits).toContainEqual({ trait: 'format', value: 'video', top: 2, bottom: 1 })
    // Every post is on LinkedIn: shared by all, so it tells nothing apart.
    expect(traits.find((t) => t.trait === 'platform')).toBeUndefined()
  })
})

describe('bestWindowsFrom', () => {
  const best = (basis: 'yours' | 'antwork' | 'common'): BestTimes =>
    ({ platform: 'linkedin', timezone: 'Europe/Madrid', basedOnPosts: 2, basis, hours: [], days: [], top: [{ day: 1, hour: 9, score: 1, basis }] }) as BestTimes

  it('lists windows from the account own posts', () => {
    expect(bestWindowsFrom('a1', best('yours'))).toMatchObject({ fromOwnPosts: [{ day: 'Tuesday', time: '09:00' }], fallback: [] })
  })

  it('labels a fallback when the account has too few posts of its own', () => {
    expect(bestWindowsFrom('a1', best('common'))).toMatchObject({ fromOwnPosts: [], fallback: [{ day: 'Tuesday', time: '09:00', basis: 'common' }] })
  })
})

describe('followerChanges', () => {
  it('takes the first and last measured count, and skips an account measured once', () => {
    const rows = [
      { date: '2026-10-02', accountId: 'a1', accountName: 'Acme', platform: 'x', followers: 120 },
      { date: '2026-10-01', accountId: 'a1', accountName: 'Acme', platform: 'x', followers: 100 },
      { date: '2026-10-03', accountId: 'a1', accountName: 'Acme', platform: 'x', followers: null },
      { date: '2026-10-02', accountId: 'a2', platform: 'x', followers: 7 },
    ]
    expect(followerChanges(rows)).toEqual([
      { accountId: 'a1', accountName: 'Acme', platform: 'x', startDate: '2026-10-01', endDate: '2026-10-02', start: 100, end: 120, change: 20 },
    ])
  })
})

describe('postAgainToday', () => {
  const rows = [
    row(1, { publishedAt: '2026-10-20T09:00:00.000Z' }),
    row(2, { publishedAt: '2026-10-20T15:00:00.000Z' }),
    row(3, { publishedAt: '2026-10-22T09:00:00.000Z' }),
  ]

  it('states the counts as facts, never as an instruction', () => {
    const cap = { limit: 15, windowHours: 24 as const, tier: 'free' as const, publishedLast24h: 1, scheduledNext24h: 2, remaining: 12 }
    const today = postAgainToday({ id: 'a1', platform: 'linkedin' }, cap, rows, 'UTC')
    expect(today).toMatchObject({ publishedLast24h: 1, scheduledNext24h: 2, dailyCap: 15, remaining: 12, typicalPerPostingDay: 1.5, postingDays: 2 })
    expect(today.summary).toBe(
      '1 published in the last 24 hours; 2 scheduled in the next 24 hours; on the days it posts, this account usually publishes 1.5 (2 posting days in this window); 12 of 15 left in the rolling 24-hour cap.',
    )
    expect(today.summary).not.toMatch(/\b(post|publish|schedule) (now|again|more)\b/i)
  })

  it('keeps unknown counts null instead of zero', () => {
    const today = postAgainToday({ id: 'a9', platform: 'x' }, null, rows, 'UTC')
    expect(today).toMatchObject({ publishedLast24h: null, dailyCap: null, typicalPerPostingDay: null, postingDays: 0 })
  })
})
