import {
  buildDailySeries,
  formatRate,
  rowsInSlot,
  buildSlotHeatmap,
  kpiDeltas,
  MIN_POSTS_FOR_BEST,
  summariseKpis,
  TIME_BANDS,
} from '@/lib/metrics/analytics-summary'
import type { PerformanceRow, PlatformSummary } from '@/lib/metrics/performance'

const platform = (over: Partial<PlatformSummary>): PlatformSummary => ({
  platform: 'linkedin',
  postCount: 0,
  totals: {},
  engagement: null,
  rate: null,
  skipped: 0,
  syncedAt: null,
  oldestAsOf: null,
  ...over,
})

const row = (over: Partial<PerformanceRow>): PerformanceRow => ({
  postId: 'p',
  platform: 'linkedin',
  text: '',
  publishedAt: null,
  metrics: {} as PerformanceRow['metrics'],
  engagement: null,
  rate: null,
  degraded: [],
  ...over,
})

describe('summariseKpis', () => {
  it('reports which reach bases it summed', () => {
    // THE CAVEAT THE HEADLINE CARRIES. `ReachBasis` spans impressions, views,
    // reach and a 30-day window, so this total can be adding LinkedIn
    // impressions to TikTok views. Shown anyway, but never silently.
    const totals = summariseKpis([
      platform({ platform: 'linkedin', totals: { impressions: 1000 }, reachBasis: 'impressions', postCount: 2 }),
      platform({ platform: 'tiktok', totals: { impressions: 500 }, reachBasis: 'views', postCount: 1 }),
    ])
    expect(totals.impressions).toBe(1500)
    expect(totals.bases.sort()).toEqual(['impressions', 'views'])
    expect(totals.posts).toBe(3)
  })

  it('falls back to reach when a platform reports no impressions', () => {
    const totals = summariseKpis([platform({ totals: { reach: 300 }, reachBasis: 'reach' })])
    expect(totals.impressions).toBe(300)
  })

  it('stays null rather than zero when nothing is measurable', () => {
    // A dash and a zero mean different things: nobody saw it, versus nobody
    // could tell us.
    const totals = summariseKpis([platform({ postCount: 4 })])
    expect(totals.impressions).toBeNull()
    expect(totals.engagements).toBeNull()
    expect(totals.rate).toBeNull()
    expect(totals.posts).toBe(4)
  })

  it('returns the rate as a PERCENTAGE, not a fraction', () => {
    // THE BUG THIS PINS. `PerformanceRow.rate` has always been a percentage —
    // `performance.ts` rounds it to one decimal of one. This function briefly
    // returned a 0-1 fraction under the same name, so three call sites
    // multiplied by 100 again and the top-posts panel rendered 850.0%.
    const totals = summariseKpis([
      platform({ totals: { impressions: 2000 }, engagement: 170 }),
    ])
    expect(totals.rate).toBeCloseTo(8.5, 1)
    expect(formatRate(totals.rate)).toBe('8.5%')
  })

  it('never divides by zero impressions', () => {
    const totals = summariseKpis([platform({ totals: { impressions: 0 }, engagement: 12 })])
    expect(totals.rate).toBeNull()
  })
})

describe('kpiDeltas', () => {
  const current = summariseKpis([
    platform({ totals: { impressions: 1100 }, engagement: 66, postCount: 6 }),
  ])
  const previous = summariseKpis([
    platform({ totals: { impressions: 1000 }, engagement: 67, postCount: 2 }),
  ])

  it('moves a rate in points, not percent', () => {
    // 6% down from 6.7% is "-0.7pt". Calling it "-10%" invites reading it as a
    // collapse in engagement.
    const deltas = kpiDeltas(current, previous)
    expect(deltas.rate?.kind).toBe('points')
    expect(deltas.rate?.value).toBeCloseTo(6 - 6.7, 1)
  })

  it('moves post count in whole posts', () => {
    // "+200%" on a base of two is noise.
    expect(kpiDeltas(current, previous).posts).toEqual({ kind: 'absolute', value: 4 })
  })

  it('has no opinion without a baseline', () => {
    const deltas = kpiDeltas(current, null)
    expect(deltas.impressions).toBeNull()
    expect(deltas.posts).toBeNull()
  })

  it('refuses a percentage against a zero baseline', () => {
    const zero = summariseKpis([platform({ totals: { impressions: 0 } })])
    expect(kpiDeltas(current, zero).impressions).toBeNull()
  })
})

describe('buildDailySeries', () => {
  it('emits the empty days too', () => {
    // The gaps are the message: "you did not post here". The chart this
    // replaces smoothed them into a flat line near zero.
    const series = buildDailySeries(
      [row({ publishedAt: new Date(2026, 7, 3, 10).toISOString() })],
      { from: new Date(2026, 7, 1).toISOString(), to: new Date(2026, 7, 5).toISOString() }
    )
    expect(series).toHaveLength(5)
    expect(series.map((d) => d.posts)).toEqual([0, 0, 1, 0, 0])
  })

  it('counts only measured impressions', () => {
    const series = buildDailySeries(
      [
        row({
          publishedAt: new Date(2026, 7, 1, 9).toISOString(),
          metrics: {
            impressions: { state: 'measured', value: 400 },
          } as unknown as PerformanceRow['metrics'],
        }),
        row({
          publishedAt: new Date(2026, 7, 1, 11).toISOString(),
          metrics: {
            impressions: { state: 'unsupported' },
          } as unknown as PerformanceRow['metrics'],
        }),
      ],
      { from: new Date(2026, 7, 1).toISOString(), to: new Date(2026, 7, 1).toISOString() }
    )
    expect(series[0]).toEqual({ date: '2026-08-01', impressions: 400, posts: 2 })
  })

  it('cannot run away on a malformed window', () => {
    const series = buildDailySeries([], {
      from: new Date(2020, 0, 1).toISOString(),
      to: new Date(2030, 0, 1).toISOString(),
    })
    expect(series.length).toBeLessThanOrEqual(400)
  })
})

describe('buildSlotHeatmap', () => {
  const at = (day: number, hour: number) => {
    // 2026-08-03 is a Monday.
    const d = new Date(2026, 7, 3 + day, hour)
    return d.toISOString()
  }

  it('covers the whole clock, so no post is dropped', () => {
    const map = buildSlotHeatmap([row({ publishedAt: at(0, 2), rate: 0.05 })])
    expect(TIME_BANDS).toHaveLength(6)
    expect(map.slots).toHaveLength(6 * 7)
    // 02:00 lands in the 00–04 band rather than nowhere.
    expect(map.slots.find((s) => s.bandKey === '00' && s.posts > 0)).toBeDefined()
  })

  it('averages the rate rather than summing it', () => {
    const map = buildSlotHeatmap([
      row({ publishedAt: at(0, 9), rate: 0.04 }),
      row({ publishedAt: at(0, 10), rate: 0.08 }),
    ])
    const slot = map.slots.find((s) => s.posts === 2)
    expect(slot?.rate).toBeCloseTo(0.06)
    expect(map.peak).toBeCloseTo(0.06)
  })

  it('withholds a best slot until it means something', () => {
    // THE GUARD. A few posts spread over 42 slots leave most slots with one
    // post or none; without this one lucky post becomes "your strongest slot".
    const lucky = buildSlotHeatmap([row({ publishedAt: at(0, 9), rate: 0.9 })])
    expect(lucky.best).toBeNull()

    const enough = buildSlotHeatmap(
      Array.from({ length: MIN_POSTS_FOR_BEST }, () => row({ publishedAt: at(0, 9), rate: 0.9 }))
    )
    expect(enough.best?.posts).toBe(MIN_POSTS_FOR_BEST)
  })

  it('picks the best by rate, not by volume', () => {
    const rows = [
      ...Array.from({ length: 5 }, () => row({ publishedAt: at(0, 9), rate: 0.02 })),
      ...Array.from({ length: 3 }, () => row({ publishedAt: at(2, 18), rate: 0.09 })),
    ]
    const map = buildSlotHeatmap(rows)
    expect(map.best?.bandKey).toBe('16')
    expect(map.best?.rate).toBeCloseTo(0.09)
  })

  it('ignores posts with no measurable rate', () => {
    const map = buildSlotHeatmap([row({ publishedAt: at(0, 9), rate: null })])
    expect(map.peak).toBeNull()
    expect(map.slots.every((s) => s.posts === 0)).toBe(true)
  })
})

describe('formatRate', () => {
  it('takes a percentage and does not scale it', () => {
    // The single formatter exists so the suffix is written in one place. Every
    // caller passes a percentage; none may pass a fraction.
    expect(formatRate(8.46)).toBe('8.5%')
    expect(formatRate(2.1)).toBe('2.1%')
    expect(formatRate(0)).toBe('0.0%')
  })

  it('shows a dash for a rate that could not be computed', () => {
    expect(formatRate(null)).toBe('—')
  })

  it('never produces an impossible engagement rate from a plausible input', () => {
    // A plausible row: 170 engagements on 2,000 impressions. Anything three
    // digits long here means a unit was applied twice.
    const rate = Math.round((170 / 2000) * 1000) / 10
    expect(Number(formatRate(rate).replace('%', ''))).toBeLessThan(100)
  })
})

describe('rowsInSlot', () => {
  // 2026-08-03 is a Monday.
  const at = (dayOffset: number, hour: number) =>
    new Date(2026, 7, 3 + dayOffset, hour).toISOString()

  it('returns exactly the posts the heatmap counted in that cell', () => {
    // The two must agree. If they banded an hour differently, clicking a cell
    // would list posts from a different cell and nothing would look wrong.
    const rows = [
      row({ postId: 'a', publishedAt: at(0, 9), rate: 4 }),
      row({ postId: 'b', publishedAt: at(0, 11), rate: 6 }),
      row({ postId: 'c', publishedAt: at(0, 13), rate: 8 }),
      row({ postId: 'd', publishedAt: at(1, 9), rate: 2 }),
    ]
    const heat = buildSlotHeatmap(rows)
    const monMorning = heat.slots.find((s) => s.weekday === 1 && s.bandKey === '08')

    const listed = rowsInSlot(rows, { weekday: 1, bandKey: '08' })
    expect(listed.map((r) => r.postId)).toEqual(['a', 'b'])
    expect(listed).toHaveLength(monMorning?.posts ?? -1)
  })

  it('is empty for a slot nobody posted in', () => {
    expect(rowsInSlot([row({ publishedAt: at(0, 9), rate: 4 })], { weekday: 6, bandKey: '20' }))
      .toEqual([])
  })

  it('ignores an unknown band rather than matching everything', () => {
    expect(rowsInSlot([row({ publishedAt: at(0, 9), rate: 4 })], { weekday: 1, bandKey: 'xx' }))
      .toEqual([])
  })

  it('includes a post with no measurable rate, which the heatmap excludes', () => {
    // Deliberate: the cell's colour comes from rates, but "what did I publish
    // then" is a different question and an unmeasured post was still published.
    const rows = [row({ postId: 'z', publishedAt: at(0, 9), rate: null })]
    expect(rowsInSlot(rows, { weekday: 1, bandKey: '08' }).map((r) => r.postId)).toEqual(['z'])
  })
})
