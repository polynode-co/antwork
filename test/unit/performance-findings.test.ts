/**
 * The findings MCP `get_performance` and `GET /api/v1/analytics/performance?findings=1`
 * return. Every claim is checked against the numbers it is made from, and
 * against its floor.
 */
import {
  MIN_RATED_POSTS,
  bestWindowsFrom,
  buildDigest,
  compareWindows,
  followerGrowth,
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
      { accountId: 'a1', accountName: 'Acme', platform: 'x', startDate: '2026-10-01', endDate: '2026-10-02', start: 100, end: 120, change: 20, changePct: 20 },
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

const follows = (n: number | null, visits: number | null = null) => ({
  follows: n === null ? { value: null, state: 'unsupported' } : { value: n, state: 'measured' },
  profileVisits: visits === null ? { value: null, state: 'unsupported' } : { value: visits, state: 'measured' },
})

describe('followerGrowth', () => {
  // The question an agent gets: "why does my account get no followers".
  it('ranks the posts that brought followers and names what they share', () => {
    const rows = [
      row(1, { platform: 'instagram', format: 'carousel', metrics: follows(12, 40) as never }),
      row(2, { platform: 'instagram', format: 'carousel', metrics: follows(5) as never }),
      row(3, { platform: 'instagram', format: 'image', metrics: follows(0) as never }),
      row(4, { platform: 'instagram', format: 'image', metrics: follows(0) as never }),
      row(5, { platform: 'x', metrics: follows(null) as never }),
    ]
    const g = followerGrowth(rows, 'UTC')
    expect(g.measuredPosts).toBe(4)
    expect(g.follows).toBe(17)
    expect(g.topPosts.map((p) => [p.postId, p.follows, p.profileVisits])).toEqual([['p1', 12, 40], ['p2', 5, null]])
    expect(g.sharedTraits).toContainEqual(expect.objectContaining({ trait: 'format', value: 'carousel', top: 2, bottom: 0 }))
    expect(g.notMeasuredOn).toEqual(['x'])
  })

  it('claims no traits from too few posts', () => {
    const g = followerGrowth([row(1, { metrics: follows(3) as never }), row(2, { metrics: follows(0) as never })], 'UTC')
    expect(g.sharedTraits).toEqual([])
  })
})

describe('buildDigest', () => {
  const base = {
    from: '2026-10-27T00:00:00.000Z',
    to: '2026-11-02T12:00:00.000Z',
    days: 7,
    ranking: { enoughData: false, ratedPosts: 2, needed: MIN_RATED_POSTS } as const,
    timeZone: 'UTC',
  }

  it('reads as a report, from the same numbers', () => {
    const d = buildDigest({
      ...base,
      rows: [row(1, { platform: 'x', engagement: 30, text: 'best one' }), row(2, { platform: 'x', engagement: 5 }), row(3, { platform: 'linkedin', engagement: 1 })],
      comparison: compareWindows([summary({ platform: 'x', engagement: 35 }), summary({ engagement: 1 })], [summary({ platform: 'x', engagement: 24 }), summary({ engagement: 1 })]),
      followers: [{ accountId: 'a1', accountName: null, platform: 'x', startDate: 'a', endDate: 'b', start: 10, end: 14, change: 4, changePct: 40 }],
      failed: 2,
      scheduledNext7Days: 9,
    })
    expect(d.published).toEqual({ total: 3, byPlatform: { x: 2, linkedin: 1 } })
    expect(d.engagement).toEqual({ current: 36, previous: 25, change: 0.44 })
    expect(d.topPost?.postId).toBe('p1')
    expect(d.lines).toEqual([
      '3 posts published in the last 7 days (2 on x, 1 on linkedin).',
      '36 likes, comments and shares, up 44% on the 7 days before.',
      'Top post (x, 30 engagements): "best one".',
      'Followers +4 (+40%) across 1 account.',
      '2 posts failed to publish in this window.',
      '9 posts scheduled for the next 7 days.',
    ])
  })

  it('says an empty window plainly and leaves out what it could not read', () => {
    const d = buildDigest({ ...base, rows: [], comparison: [], followers: [], failed: null, scheduledNext7Days: null })
    expect(d.lines).toEqual(['Nothing was published in the last 7 days.'])
    expect(d.topPost).toBeNull()
  })
})
