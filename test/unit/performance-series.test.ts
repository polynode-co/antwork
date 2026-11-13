/**
 * `get_performance`'s default shape since 2026-11-13 (#2871): `daily` and
 * `followers` as columns aligned with `dates`, post rows without unmeasured cells.
 */
import { dailySeries, followerSeries, intervalFor, slimRows, SERIES_TEXT_CHARS, weekOf } from '@/lib/metrics/performance-series'

const day = (date: string, platform: string, cells: Record<string, unknown> = {}) => ({
  date, platform, likes: null, comments: null, shares: null, impressions: null, reachBasis: null,
  reach: null, saves: null, clicks: null, bookmarks: null, linkClicks: null, profileVisits: null, follows: null,
  watchTimeSeconds: null, degraded: null, awaitingPermission: null, ...cells,
})

describe('dailySeries', () => {
  const rows = [
    day('2026-11-01', 'linkedin', { likes: 3, impressions: 120, reachBasis: 'impressions' }),
    day('2026-11-01', 'tiktok', { reachBasis: 'views' }),
    day('2026-11-01', 'all', { likes: 3 }),
    day('2026-11-02', 'linkedin', { likes: 0, impressions: null, reachBasis: 'impressions', degraded: 'impressions' }),
    day('2026-11-02', 'tiktok', { reachBasis: 'views', awaitingPermission: 'likes' }),
    day('2026-11-02', 'all', { likes: 0 }),
    day('2026-11-03', 'linkedin', { likes: 5, impressions: 80, reachBasis: 'impressions' }),
    day('2026-11-03', 'tiktok', { reachBasis: 'views' }),
    day('2026-11-03', 'all', { likes: 5 }),
  ]

  it('aligns every metric with dates, a measured 0 apart from an unmeasured null', () => {
    const s = dailySeries(rows)
    expect(s.interval).toBe('day')
    expect(s.dates).toEqual(['2026-11-01', '2026-11-02', '2026-11-03'])
    expect(s.series.linkedin).toEqual({ likes: [3, 0, 5], impressions: [120, null, 80] })
    // No `all`: a total is the platforms added, never impressions across bases.
    expect(s.series.all).toBeUndefined()
  })

  it('leaves out a platform and a metric never measured, and keeps their basis and notes', () => {
    const s = dailySeries(rows)
    expect(s.series.tiktok).toBeUndefined()
    expect(s.series.linkedin.comments).toBeUndefined()
    expect(s.reachBasis).toEqual({ linkedin: 'impressions', tiktok: 'views' })
    expect(s.notes).toEqual({
      linkedin: { '2026-11-02': { degraded: 'impressions' } },
      tiktok: { '2026-11-02': { awaitingPermission: 'likes' } },
    })
  })

  it('answers no dates for no rows', () => {
    expect(dailySeries([])).toEqual({ interval: 'day', dates: [], series: {}, reachBasis: {} })
  })

  it('past 31 days sums each Monday-to-Sunday week, a week with no reading null', () => {
    expect(intervalFor(31)).toBe('day')
    expect(intervalFor(32)).toBe('week')
    expect(weekOf('2026-11-01')).toBe('2026-10-26') // a Sunday
    expect(weekOf('2026-11-02')).toBe('2026-11-02') // a Monday
    const s = dailySeries(
      [
        day('2026-10-31', 'linkedin', { likes: 2 }),
        day('2026-11-01', 'linkedin', { likes: 3 }),
        day('2026-11-02', 'linkedin', { likes: null }),
        day('2026-11-09', 'linkedin', { likes: 0 }),
      ],
      'week',
    )
    expect(s).toMatchObject({ interval: 'week', dates: ['2026-10-26', '2026-11-02', '2026-11-09'] })
    expect(s.series.linkedin.likes).toEqual([5, null, 0])
  })
})

describe('followerSeries', () => {
  it('fills every day of the window, a day without a reading as null (a gap, not a join)', () => {
    const s = followerSeries(
      [
        { date: '2026-11-01', accountId: 'a', accountName: 'Acme', platform: 'x', followers: 100 },
        { date: '2026-11-03', accountId: 'a', accountName: 'Acme', platform: 'x', followers: 104, approximate: true },
        { date: '2026-11-02', accountId: 'b', accountName: 'Beta', platform: 'tiktok', followers: null, unavailableReason: 'requires_scope' },
        { date: '2026-10-20', accountId: 'a', accountName: 'Acme', platform: 'x', followers: 1 },
      ],
      { from: '2026-11-01', to: '2026-11-04' },
    )
    expect(s.interval).toBe('day')
    expect(s.dates).toEqual(['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04'])
    expect(s.accounts).toEqual([
      { accountId: 'a', account: 'Acme', platform: 'x', followers: [100, null, 104, null], approximate: ['2026-11-03'] },
      { accountId: 'b', account: 'Beta', platform: 'tiktok', followers: [null, null, null, null], unavailableReason: 'requires_scope' },
    ])
  })
})

describe('followerSeries weekly', () => {
  it("keeps each week's last count", () => {
    const s = followerSeries(
      [
        { date: '2026-11-02', accountId: 'a', accountName: 'Acme', platform: 'x', followers: 100 },
        { date: '2026-11-04', accountId: 'a', accountName: 'Acme', platform: 'x', followers: 103 },
        { date: '2026-11-05', accountId: 'a', accountName: 'Acme', platform: 'x', followers: null },
      ],
      { from: '2026-11-02', to: '2026-11-15' },
      'week',
    )
    expect(s.dates).toEqual(['2026-11-02', '2026-11-09'])
    expect(s.accounts[0].followers).toEqual([103, null])
  })
})

describe('slimRows', () => {
  it('drops unmeasured and empty cells and cuts long text', () => {
    const [row] = slimRows([{ postId: 'p1', text: 'x'.repeat(3000), likes: 0, comments: null, degraded: '' }])
    expect(row).toEqual({ postId: 'p1', text: expect.any(String), likes: 0, textTruncated: true })
    expect((row.text as string).length).toBeLessThanOrEqual(SERIES_TEXT_CHARS)
    expect(slimRows([{ text: 'short' }])).toEqual([{ text: 'short' }])
  })
})
