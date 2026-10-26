import { deriveInsights } from '@/lib/metrics/analytics-insights'
import { buildSlotHeatmap, summariseKpis } from '@/lib/metrics/analytics-summary'
import type { PerformanceRow, PlatformSummary } from '@/lib/metrics/performance'

/**
 * The analytics page's "what your agent sees" panel may only say what the
 * window's own numbers say, and only above a floor of posts. These pin both.
 */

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

const run = (platforms: PlatformSummary[], rows: PerformanceRow[], previous: PlatformSummary[] | null = null) =>
  deriveInsights({
    platforms,
    rows,
    kpis: summariseKpis(platforms),
    previous: previous ? summariseKpis(previous) : null,
    heatmap: buildSlotHeatmap(rows),
  })

describe('deriveInsights', () => {
  it('says nothing about a window too thin to read', () => {
    const platforms = [
      platform({ platform: 'linkedin', postCount: 1, rate: 9, engagement: 9, totals: { impressions: 100 } }),
      platform({ platform: 'x', postCount: 1, rate: 2, engagement: 2, totals: { impressions: 100 } }),
    ]
    const rows = [row({ rate: 9 }), row({ platform: 'x', rate: 2 })]
    expect(run(platforms, rows)).toEqual([])
  })

  it('names the best network only against another with enough posts', () => {
    const platforms = [
      platform({ platform: 'linkedin', postCount: 4, rate: 8, engagement: 80, totals: { impressions: 1000 } }),
      platform({ platform: 'x', postCount: 3, rate: 2, engagement: 20, totals: { impressions: 1000 } }),
      platform({ platform: 'threads', postCount: 1, rate: 30, engagement: 3, totals: { impressions: 10 } }),
    ]
    const best = run(platforms, []).find((i) => i.kind === 'bestNetwork')
    // Threads has the highest rate on one post, and is not eligible.
    expect(best).toMatchObject({ platform: 'linkedin', rate: 8, runnerUp: { platform: 'x', rate: 2 } })
  })

  it('reports an engagement move only past the noise floor', () => {
    const now = [platform({ postCount: 5, engagement: 128, rate: 5, totals: { impressions: 2000 } })]
    const before = [platform({ postCount: 5, engagement: 100, rate: 5, totals: { impressions: 2000 } })]
    expect(run(now, [], before).find((i) => i.kind === 'engagementTrend')).toMatchObject({
      change: 0.28,
      previous: 100,
      current: 128,
    })

    const flat = [platform({ postCount: 5, engagement: 105, rate: 5, totals: { impressions: 2000 } })]
    expect(run(flat, [], before).find((i) => i.kind === 'engagementTrend')).toBeUndefined()
  })

  it('compares the top post with the mean post rate', () => {
    const platforms = [platform({ postCount: 3, engagement: 30, rate: 3, totals: { impressions: 1000 } })]
    const rows = [row({ rate: 2 }), row({ rate: 2 }), row({ rate: 8 })]
    // Mean post rate is 4, so the best post is 2x it.
    expect(run(platforms, rows).find((i) => i.kind === 'topPost')).toMatchObject({
      rate: 8,
      overall: 4,
      multiple: 2,
    })
  })
})
