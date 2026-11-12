import fs from 'fs'
import path from 'path'
import { awaitingPermission, measured, unsupported, type MetricCell } from '@/lib/metrics/metric-model'
import type { PerformanceRow } from '@/lib/metrics/performance'
import {
  conversationOf,
  isDerivedMetric,
  KEY_METRIC_RANKING,
  keyMetricFor,
  keyMetricFormula,
  metricScorer,
  preferredKeyMetric,
  rowMetricValue,
} from '@/lib/metrics/key-metric'
import { bestFormatFinding, bestPosts, formatAverages } from '@/lib/metrics/analytics-overview'
import { signalMetric } from '@/lib/platforms/discovery/rank'

/**
 * The per-network key metric: what the analytics page judges an account by
 * and what `get_post_context` ranks its top posts by.
 */

const cells = (values: Partial<Record<string, MetricCell>>) => values as PerformanceRow['metrics']

let seq = 0
const row = (platform: string, values: Record<string, number | MetricCell>, over: Partial<PerformanceRow> = {}): PerformanceRow => {
  const metrics = cells(
    Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? measured(v) : v])),
  )
  const parts = (['likes', 'comments', 'shares'] as const)
    .map((f) => metrics[f])
    .filter((c): c is MetricCell & { value: number } => !!c && c.state === 'measured' && c.value !== null)
  return {
    postId: `p${++seq}`,
    platform,
    text: 'post',
    publishedAt: '2026-10-01T10:00:00.000Z',
    accountId: 'a1',
    metrics,
    engagement: parts.length ? parts.reduce((s, c) => s + c.value, 0) : null,
    rate: null,
    degraded: [],
    ...over,
  }
}

const DELIVERY = ['telegram', 'discord', 'slack', 'google_business']

describe('the two ranking tables', () => {
  it('mirrors RANKING in the MCP drafting context, platform by platform', () => {
    // The page and the drafting context must agree about which post "worked".
    const ts = fs.readFileSync(path.join(process.cwd(), 'src/lib/posts/post-context.ts'), 'utf8')
    const block = ts.slice(ts.indexOf('const RANKING'), ts.indexOf('};', ts.indexOf('const RANKING')))
    const parsed: Record<string, string[]> = {}
    for (const match of block.matchAll(/(\w+): \[([^\]]*)\]/g)) {
      parsed[match[1]] = [...match[2].matchAll(/'(\w+)'/g)].map((m) => m[1])
    }
    expect(Object.keys(parsed).length).toBeGreaterThanOrEqual(14)
    expect(Object.fromEntries(Object.entries(KEY_METRIC_RANKING).map(([k, v]) => [k, [...v]]))).toEqual(parsed)
  })

  it('ranks by the researched signals', () => {
    expect(KEY_METRIC_RANKING.instagram).toEqual(['sharesPerReach', 'likesPerReach', 'saves'])
    expect(KEY_METRIC_RANKING.facebook).toEqual(['conversationPerReach', 'conversation', 'reach'])
    expect(KEY_METRIC_RANKING.x).toEqual(['conversationPerImpression', 'conversation'])
    expect(KEY_METRIC_RANKING.youtube).toEqual(['watchTimeSeconds', 'impressions', 'engagement'])
    // Link clicks and follows are outcomes, not how a network judges a post.
    for (const ranking of Object.values(KEY_METRIC_RANKING)) expect(ranking).not.toContain('follows')
    for (const p of ['x', 'linkedin', 'facebook']) expect(KEY_METRIC_RANKING[p]).not.toContain('linkClicks')
  })

  it('gives a delivery network no key metric, not an engagement stand-in', () => {
    for (const p of DELIVERY) {
      expect(KEY_METRIC_RANKING[p]).toEqual([])
      expect(preferredKeyMetric(p)).toBeNull()
      expect(keyMetricFor(p, [row(p, { likes: 3 }), row(p, { likes: 5 })])).toBeNull()
    }
    expect(keyMetricFor('myspace', [row('myspace', { likes: 3 }), row('myspace', { likes: 5 })])).toBeNull()
  })
})

describe('rates per reach, with the floor', () => {
  it('divides by reach and leaves out a post far below the account median', () => {
    const rows = [
      row('instagram', { shares: 10, reach: 1000 }),
      row('instagram', { shares: 30, reach: 1200 }),
      row('instagram', { shares: 4, reach: 900 }),
      // 2 shares on a reach of 50 would be 4%, the best rate; 50 < 30% of the median (900).
      row('instagram', { shares: 2, reach: 50 }),
    ]
    const score = metricScorer('sharesPerReach', rows)
    expect(score(rows[0])).toBeCloseTo(0.01)
    expect(score(rows[1])).toBeCloseTo(0.025)
    expect(score(rows[3])).toBeNull()
    expect(rowMetricValue(rows[3], 'sharesPerReach', rows)).toBeNull()
    expect(keyMetricFor('instagram', rows)).toBe('sharesPerReach')
  })

  it('counts a post exactly at the floor and refuses a zero denominator', () => {
    const rows = [
      row('instagram', { likes: 10, reach: 100 }),
      row('instagram', { likes: 10, reach: 100 }),
      row('instagram', { likes: 3, reach: 30 }),
      row('instagram', { likes: 3, reach: 0 }),
    ]
    const score = metricScorer('likesPerReach', rows)
    expect(score(rows[2])).toBeCloseTo(0.1)
    expect(score(rows[3])).toBeNull()
  })

  it('is not measured without a denominator, and falls to the next metric', () => {
    // Reach not released by the platform: no rate, so likes per reach is out too; saves is next.
    const rows = [
      row('instagram', { shares: 4, likes: 9, saves: 3, reach: awaitingPermission() }),
      row('instagram', { shares: 2, likes: 4, saves: 5, reach: awaitingPermission() }),
    ]
    expect(keyMetricFor('instagram', rows)).toBe('saves')
  })

  it('formats averages of a rate per format', () => {
    const rows = [
      row('instagram', { shares: 30, reach: 1000 }, { format: 'carousel' }),
      row('instagram', { shares: 10, reach: 1000 }, { format: 'image' }),
    ]
    expect(formatAverages(rows, 'sharesPerReach').map((a) => [a.format, a.average])).toEqual([
      ['carousel', 0.03],
      ['image', 0.01],
    ])
  })
})

describe('conversation scores', () => {
  it('weighs Facebook comments and shares 3x a reaction', () => {
    expect(conversationOf(row('facebook', { likes: 10, comments: 2, shares: 1 }))).toBe(19)
  })

  it('reads a Facebook page post without comments from its measured parts', () => {
    expect(conversationOf(row('facebook', { likes: 10, comments: unsupported('not_exposed_by_api'), shares: 1 }))).toBe(13)
    expect(conversationOf(row('facebook', { likes: unsupported('not_exposed_by_api') }))).toBeNull()
  })

  it('weighs Threads replies 3x and reposts + quotes 2x, per view', () => {
    const rows = [row('threads', { likes: 10, comments: 2, shares: 1, impressions: 100 }), row('threads', { likes: 1, impressions: 100 })]
    expect(conversationOf(rows[0])).toBe(18)
    expect(metricScorer('conversationPerView', rows)(rows[0])).toBeCloseTo(0.18)
    expect(keyMetricFor('threads', rows)).toBe('conversationPerView')
  })

  it('weighs Bluesky replies and reposts 2x', () => {
    expect(conversationOf(row('bluesky', { likes: 10, comments: 1, shares: 2 }))).toBe(16)
  })

  it("uses X's open weights: 7x a reply, 3x a repost or quote when quotes were not read", () => {
    expect(conversationOf(row('x', { likes: 10, comments: 1, shares: 2 }))).toBe(23)
  })

  it('splits X quotes from reposts once quotes are stored', () => {
    // shares = 3 reposts + 2 quotes: 10 + 7 + 1.4 * 3 + 7 * 2.
    expect(conversationOf(row('x', { likes: 10, comments: 1, shares: 5, quotes: 2 }))).toBeCloseTo(35.2)
  })

  it('ranks X per impression where the token reads impressions, raw otherwise', () => {
    const scoped = [row('x', { likes: 10, impressions: 1000 }), row('x', { likes: 2, impressions: 400 })]
    expect(keyMetricFor('x', scoped)).toBe('conversationPerImpression')
    const basic = [
      row('x', { likes: 10, impressions: unsupported('requires_elevated_scope') }),
      row('x', { likes: 2, impressions: unsupported('requires_elevated_scope') }),
    ]
    expect(keyMetricFor('x', basic)).toBe('conversation')
  })

  it('ranks LinkedIn by engagement per impression', () => {
    const rows = [row('linkedin', { likes: 10, comments: 2, impressions: 400 }), row('linkedin', { likes: 30, impressions: 1000 })]
    expect(keyMetricFor('linkedin', rows)).toBe('engagementPerImpression')
    expect(metricScorer('engagementPerImpression', rows)(rows[0])).toBeCloseTo(0.03)
  })
})

describe('everything downstream of the key metric', () => {
  it('picks the best post per account on its own metric', () => {
    const rows = [
      // Most likes, but per person reached the second post was shared far more.
      row('instagram', { likes: 500, shares: 5, reach: 10000 }),
      row('instagram', { likes: 40, shares: 40, reach: 8000 }),
      row('instagram', { likes: 50, shares: 6, reach: 9000 }),
    ]
    const [best] = bestPosts(rows, [{ id: 'a1', platform: 'instagram' }])
    expect(best.metric).toBe('sharesPerReach')
    expect(best.row.postId).toBe(rows[1].postId)
  })

  it('skips a delivery network in findings', () => {
    const rows = [1, 2, 3, 4].map((i) => row('telegram', { likes: i }, { format: i % 2 ? 'image' : 'text' }))
    expect(bestFormatFinding(rows, [{ id: 'a1', platform: 'telegram' }])).toBeNull()
    expect(bestPosts(rows, [{ id: 'a1', platform: 'telegram' }])).toEqual([])
  })

  it('keeps discovery on the public signal a stranger post shows', () => {
    expect(signalMetric('instagram')).toBe('engagement')
    expect(signalMetric('linkedin')).toBe('engagement')
    expect(signalMetric('tiktok')).toBe('impressions')
    expect(signalMetric('pinterest')).toBe('impressions')
  })

  it('states each formula in a short phrase for the AI', () => {
    expect(keyMetricFormula('instagram', 'sharesPerReach')).toBe('shares ÷ people reached')
    expect(keyMetricFormula('facebook', 'conversationPerReach')).toBe('(reactions + 3×comments + 3×shares) ÷ people reached')
    expect(keyMetricFormula('x', 'conversationPerImpression')).toBe('(likes + 7×replies + 1.4×reposts + 7×quotes) ÷ impressions')
    expect(keyMetricFormula('threads', 'conversationPerView')).toBe('(likes + 3×replies + 2×reposts and quotes) ÷ views')
    expect(keyMetricFormula('youtube', 'watchTimeSeconds')).toBe('total watch time')
    // No derived metric reaches the AI as its bare identifier.
    for (const [platform, ranking] of Object.entries(KEY_METRIC_RANKING)) {
      for (const metric of ranking.filter(isDerivedMetric)) expect(keyMetricFormula(platform, metric)).not.toBe(metric)
    }
  })
})

describe('get_post_context ranks top posts by the same metric', () => {
  // Imported lazily: the module reads Firestore, which this suite never touches.
  jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { accountPerformance } = require('@/lib/posts/post-context') as typeof import('@/lib/posts/post-context')
  const report = (rows: PerformanceRow[]) => JSON.parse(JSON.stringify({ rows }))

  it('puts the post shared most per person reached first, not the most liked', () => {
    const rows = [
      row('instagram', { likes: 500, shares: 5, reach: 10000 }, { postId: 'liked' }),
      row('instagram', { likes: 40, shares: 40, reach: 8000 }, { postId: 'shared' }),
      row('instagram', { likes: 50, shares: 6, reach: 9000 }, { postId: 'middle' }),
      // Best rate on paper, but a reach of 100 is under 30% of the median reach.
      row('instagram', { likes: 5, shares: 9, reach: 100 }, { postId: 'tiny' }),
    ]
    const block = accountPerformance(report(rows), 'a1', 'instagram', undefined, 5)!
    expect(block.rankedBy).toBe('sharesPerReach')
    expect(block.rankedByMeans).toBe('shares ÷ people reached')
    expect((block.topPosts as Array<{ postId: string }>).map((p) => p.postId)).toEqual(['shared', 'middle', 'liked'])
    expect((block.topPosts as Array<{ score: number }>)[0].score).toBe(0.005)
    expect(block.postsCompared).toBe(3)
  })

  it('weighs X replies and quotes over likes', () => {
    const rows = [
      row('x', { likes: 30, comments: 0, shares: 0, impressions: 1000 }, { postId: 'likes' }),
      row('x', { likes: 5, comments: 4, shares: 2, quotes: 2, impressions: 1000 }, { postId: 'talk' }),
    ]
    const block = accountPerformance(report(rows), 'a1', 'x', undefined, 5)!
    expect(block.rankedBy).toBe('conversationPerImpression')
    expect((block.topPosts as Array<{ postId: string }>)[0].postId).toBe('talk')
  })

  it('ranks nothing on a delivery network', () => {
    const rows = [row('telegram', { likes: 3 }), row('telegram', { likes: 9 })]
    expect(accountPerformance(report(rows), 'a1', 'telegram', undefined, 5)).toBeNull()
  })
})
