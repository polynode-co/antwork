import { postReachByDay, usualReach } from '@/lib/metrics/post-reach-series'

describe('postReachByDay', () => {
  it('books each day what that reading added, from a publish-day baseline of zero', () => {
    const days = postReachByDay([
      { date: '2026-08-28', ageDays: 0, impressions: 1240 },
      { date: '2026-08-29', ageDays: 1, impressions: 1850 },
      { date: '2026-08-30', ageDays: 2, impressions: 2140 },
    ])
    expect(days.slice(0, 3).map((d) => d.value)).toEqual([1240, 610, 290])
  })

  it('leaves unobserved days null rather than zero', () => {
    const days = postReachByDay([
      { date: '2026-08-28', ageDays: 0, impressions: 100 },
      { date: '2026-08-31', ageDays: 3, impressions: 160 },
    ])
    expect(days[1].value).toBeNull()
    expect(days[2].value).toBeNull()
    expect(days[3]).toEqual({ ageDay: 3, value: 60, spanDays: 3 })
  })

  it('has no baseline when the series does not open on the publish day', () => {
    const days = postReachByDay([
      { date: '2026-08-30', ageDays: 2, impressions: 900 },
      { date: '2026-08-31', ageDays: 3, impressions: 950 },
    ])
    expect(days[2].value).toBeNull()
    expect(days[3].value).toBe(50)
  })

  it('skips a reading whose reach was carried forward', () => {
    const days = postReachByDay([
      { date: '2026-08-28', ageDays: 0, impressions: 100 },
      { date: '2026-08-29', ageDays: 1, impressions: 100, degradedFields: ['impressions'] },
    ])
    expect(days[1].value).toBeNull()
  })

  it('never reports a negative day from a counter that went down', () => {
    const days = postReachByDay([
      { date: '2026-08-28', ageDays: 0, impressions: 100 },
      { date: '2026-08-29', ageDays: 1, impressions: 90 },
    ])
    expect(days[1].value).toBe(0)
  })
})

describe('usualReach', () => {
  it('is the median of measured peers', () => {
    expect(usualReach([10, 30, 20, null, 50, 40])).toBe(30)
  })

  it('refuses to call four posts usual', () => {
    expect(usualReach([10, 20, 30, 40])).toBeNull()
  })
})
