/**
 * What brought followers per stretch between two follower counts
 * (`growthDrivers`), on platforms that report no follows per post.
 */
import { followerChangePct, growthDrivers, MIN_GROWTH_INTERVALS } from '@/lib/metrics/growth-drivers'
import { buildDigest } from '@/lib/metrics/performance-findings'
import type { PerformanceRow } from '@/lib/metrics/performance-core'

const row = (id: string, publishedAt: string, over: Partial<PerformanceRow> = {}): PerformanceRow =>
  ({
    postId: id,
    platform: 'tiktok',
    text: 'a short video caption',
    publishedAt,
    accountId: 'a1',
    metrics: {},
    engagement: 10,
    rate: 1,
    degraded: [],
    format: 'video',
    ...over,
  }) as PerformanceRow

const count = (date: string, followers: number | null, accountId = 'a1') => ({
  accountId,
  date,
  followers,
  accountName: 'Acme',
  platform: 'tiktok',
})

describe('followerChangePct', () => {
  it('is a percent of the start, one decimal, and null from zero', () => {
    expect(followerChangePct(200, 3)).toBe(1.5)
    expect(followerChangePct(0, 3)).toBeNull()
  })
})

describe('growthDrivers', () => {
  it('credits each stretch to the posts published in it', () => {
    const counts = [count('2026-11-01', 100), count('2026-11-02', 110), count('2026-11-03', 111)]
    const rows = [row('p1', '2026-11-01T18:00:00Z'), row('p2', '2026-11-02T09:00:00Z')]
    const g = growthDrivers(counts, rows, 'UTC')
    expect(g.accounts).toHaveLength(1)
    const [a] = g.accounts
    expect(a.intervals).toBe(2)
    expect(a.best.map((i) => [i.from, i.to, i.gain, i.posts.map((p) => p.postId)])).toEqual([
      ['2026-11-01', '2026-11-02', 10, ['p1']],
      ['2026-11-02', '2026-11-03', 1, ['p2']],
    ])
    expect(g.enoughData).toBe(false)
    expect(g.needed).toBe(MIN_GROWTH_INTERVALS)
    expect(g.basis).toMatch(/not proof/)
  })

  it('spreads a weekly count over its days and skips counts that are not measured', () => {
    const counts = [count('2026-11-01', 100), count('2026-11-04', null), count('2026-11-08', 114)]
    const [a] = growthDrivers(counts, [], 'UTC').accounts
    expect(a.intervals).toBe(1)
    expect(a.best[0]).toMatchObject({ days: 7, gain: 14, perDay: 2 })
  })

  it('compares stretches with posts against stretches without, and names what the best ones share', () => {
    const days = ['01', '02', '03', '04', '05', '06', '07', '08']
    const followers = [100, 120, 121, 141, 142, 143, 144, 164]
    const counts = days.map((d, i) => count(`2026-11-${d}`, followers[i]))
    // Video on the days that grew by 20, text on the days that grew by 1.
    const rows = [
      row('v1', '2026-11-01T10:00:00Z', { format: 'video' }),
      row('t1', '2026-11-02T10:00:00Z', { format: 'text' }),
      row('v2', '2026-11-03T10:00:00Z', { format: 'video' }),
      row('t2', '2026-11-04T10:00:00Z', { format: 'text' }),
      row('v3', '2026-11-07T10:00:00Z', { format: 'video' }),
    ]
    const g = growthDrivers(counts, rows, 'UTC')
    const [a] = g.accounts
    expect(g.enoughData).toBe(true)
    expect(a.withPosts).toEqual({ intervals: 5, perDay: 12.4 })
    expect(a.withoutPosts).toEqual({ intervals: 2, perDay: 1 })
    expect(a.best.map((i) => i.posts[0]?.postId)).toEqual(['v1', 'v2', 'v3'])
    expect(g.sharedTraits).toContainEqual(expect.objectContaining({ trait: 'format', value: 'video' }))
  })

  it('keeps accounts apart', () => {
    const counts = [count('2026-11-01', 10, 'a1'), count('2026-11-02', 12, 'a1'), count('2026-11-01', 500, 'a2'), count('2026-11-02', 490, 'a2')]
    const rows = [row('p1', '2026-11-01T10:00:00Z', { accountId: 'a2' })]
    const g = growthDrivers(counts, rows, 'UTC')
    const a1 = g.accounts.find((a) => a.accountId === 'a1')!
    const a2 = g.accounts.find((a) => a.accountId === 'a2')!
    expect(a1.withPosts.intervals).toBe(0)
    expect(a2.withPosts).toEqual({ intervals: 1, perDay: -10 })
    expect(a2.best).toEqual([])
  })
})

describe('the digest', () => {
  it('says how an account grew with posts and without', () => {
    const days = ['01', '02', '03', '04', '05', '06']
    const followers = [100, 110, 111, 121, 122, 123]
    const counts = days.map((d, i) => count(`2026-11-${d}`, followers[i]))
    const rows = [row('p1', '2026-11-01T10:00:00Z'), row('p2', '2026-11-03T10:00:00Z')]
    const d = buildDigest({
      from: '2026-11-01T00:00:00.000Z',
      to: '2026-11-06T12:00:00.000Z',
      days: 6,
      rows,
      comparison: [],
      ranking: { enoughData: false, ratedPosts: 0, needed: 6 },
      followers: [],
      failed: null,
      scheduledNext7Days: null,
      timeZone: 'UTC',
      growthDays: growthDrivers(counts, rows, 'UTC'),
    })
    expect(d.lines).toContain('Acme gained 10 followers a day over stretches with posts and 1 over stretches without.')
  })
})
