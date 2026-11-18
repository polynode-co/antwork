/**
 * "Where this post did best" (#3044): one post's versions ranked on what every
 * version measured, and over a window which network wins most often.
 * The same functions back the post page, the analytics overview, MCP
 * `get_performance` and `GET /api/v1/analytics/performance`.
 */
import { compareVersions, networkWins, MIN_COMPARED_POSTS } from '@/lib/metrics/version-comparison'
import { computeFindings } from '@/lib/metrics/performance-findings'
import { assemblePerformance, type PerformanceRow } from '@/lib/metrics/performance-core'
import { measured, unsupported, neverFetched, type MetricCell, type ReachBasis } from '@/lib/metrics/metric-model'
import type { ScheduledPost, SocialAccount } from '@/types/database'

type Counts = Partial<Record<'likes' | 'comments' | 'shares' | 'saves' | 'views', number | null>>

/** A version row. A count left out is `unsupported` (the platform has no such field); `null` is not read yet. */
function version(postId: string, platform: string, counts: Counts, opts: { campaignId?: string; basis?: ReachBasis; rate?: number | null } = {}): PerformanceRow {
  const cell = (v: number | null | undefined): MetricCell => (v === undefined ? unsupported('not_exposed_by_api') : v === null ? neverFetched() : measured(v))
  const basis = opts.basis ?? 'views'
  const metrics = {
    likes: cell(counts.likes),
    comments: cell(counts.comments),
    shares: cell(counts.shares),
    saves: cell(counts.saves),
    impressions: counts.views == null ? cell(counts.views) : measured(counts.views, { basis }),
  } as unknown as PerformanceRow['metrics']
  const engagement = ['likes', 'comments', 'shares'].reduce<number | null>((n, f) => {
    const v = counts[f as 'likes']
    return v == null ? n : (n ?? 0) + v
  }, null)
  return {
    postId,
    platform,
    text: 'clip',
    publishedAt: '2026-11-10T10:00:00.000Z',
    accountId: `acc-${platform}`,
    campaignId: opts.campaignId ?? 'c1',
    metrics,
    engagement,
    rate: opts.rate ?? null,
    degraded: [],
  }
}

describe('compareVersions', () => {
  it('ranks on the engagement fields every version measured, so YouTube is not punished for having no shares', () => {
    const cmp = compareVersions([
      version('yt', 'youtube', { likes: 300, comments: 40, views: 9000 }),
      version('tt', 'tiktok', { likes: 200, comments: 20, shares: 500, views: 15000 }),
      version('ig', 'instagram', { likes: 100, comments: 10, shares: 5, saves: 30, views: 4000 }),
    ])!
    expect(cmp.rankedBy).toBe('engagement')
    expect(cmp.comparedOn).toEqual(['likes', 'comments'])
    expect(cmp.versions.map((v) => [v.platform, v.score, v.rank])).toEqual([
      ['youtube', 340, 1],
      ['tiktok', 220, 2],
      ['instagram', 110, 3],
    ])
    expect(cmp.winner).toMatchObject({ platform: 'youtube', score: 340 })
    expect(cmp.runnerUp).toMatchObject({ platform: 'tiktok', score: 220 })
    expect(cmp.ratio).toBe(1.5)
    // Shares of the post's score add to ~100.
    expect(cmp.versions.map((v) => v.share)).toEqual([madeShare(340), madeShare(220), madeShare(110)])
    expect(cmp.summary).toBe('Did best on youtube: 340 likes + comments, 1.5x tiktok (220), the runner-up.')
  })

  it('names the leader of each metric measured on two versions or more, views only where they count plays', () => {
    const cmp = compareVersions([
      version('yt', 'youtube', { likes: 300, comments: 40, views: 9000 }),
      version('tt', 'tiktok', { likes: 200, comments: 20, shares: 500, views: 15000 }),
      version('fb', 'facebook', { likes: 10, comments: 1, shares: 1, views: 50000 }, { basis: 'reach' }),
    ])!
    const views = cmp.leaders.find((l) => l.metric === 'views')!
    // Facebook's 50k is reach (people), not plays: not in the views race.
    expect(views).toMatchObject({ platform: 'tiktok', value: 15000, of: 2 })
    expect(cmp.versions.find((v) => v.platform === 'facebook')!.views).toBeNull()
    const shares = cmp.leaders.find((l) => l.metric === 'shares')!
    expect(shares).toMatchObject({ platform: 'tiktok', ratio: 500 })
  })

  it('falls back to views when no engagement field is measured on two versions', () => {
    const cmp = compareVersions([
      version('a', 'youtube', { likes: null, views: 1200 }),
      version('b', 'tiktok', { likes: null, views: 300 }),
    ])!
    expect(cmp.rankedBy).toBe('views')
    expect(cmp.winner?.platform).toBe('youtube')
    expect(cmp.ratio).toBe(4)
  })

  it('leaves a version with nothing read yet unranked and last, never a zero', () => {
    const cmp = compareVersions([
      version('new', 'instagram', { likes: null, comments: null }),
      version('yt', 'youtube', { likes: 5, comments: 1 }),
      version('tt', 'tiktok', { likes: 9, comments: 3 }),
    ])!
    expect(cmp.versions.map((v) => [v.platform, v.rank, v.score])).toEqual([
      ['tiktok', 1, 12],
      ['youtube', 2, 6],
      ['instagram', null, null],
    ])
  })

  it('says it cannot compare until two versions have numbers', () => {
    const cmp = compareVersions([version('a', 'youtube', { likes: 5 }), version('b', 'tiktok', { likes: null })])!
    expect(cmp.rankedBy).toBeNull()
    expect(cmp.winner).toBeNull()
    expect(cmp.summary).toMatch(/cannot be compared/)
  })

  it('calls a tie a tie', () => {
    const cmp = compareVersions([version('a', 'youtube', { likes: 5 }), version('b', 'tiktok', { likes: 5 })])!
    expect(cmp.tie).toBe(true)
    expect(cmp.winner).toBeNull()
    expect(cmp.ratio).toBeNull()
  })

  it('gives no ratio over a runner-up at zero', () => {
    const cmp = compareVersions([version('a', 'youtube', { likes: 5 }), version('b', 'tiktok', { likes: 0 })])!
    expect(cmp.winner?.platform).toBe('youtube')
    expect(cmp.ratio).toBeNull()
  })

  it('is null for a post on one network or with no campaignId', () => {
    expect(compareVersions([version('a', 'youtube', { likes: 5 })])).toBeNull()
    expect(compareVersions([{ ...version('a', 'youtube', { likes: 5 }), campaignId: undefined }])).toBeNull()
  })

  it('ignores rows of other posts', () => {
    const cmp = compareVersions(
      [version('a', 'youtube', { likes: 5 }), version('b', 'tiktok', { likes: 9 }), version('z', 'x', { likes: 900 }, { campaignId: 'other' })],
      'c1',
    )!
    expect(cmp.versionCount).toBe(2)
    expect(cmp.winner?.platform).toBe('tiktok')
  })

  it('works on the rows assemblePerformance builds from stored post docs', () => {
    const doc = (id: string, platform: string, metrics: Record<string, number>) =>
      ({
        id,
        workspaceId: 'ws',
        accountId: `acc-${platform}`,
        platform,
        campaignId: 'c9',
        status: 'published',
        publishedAt: '2026-11-10T10:00:00.000Z',
        content: { text: 'clip' },
        // TikTok's fetcher declares the views basis when Query Videos answered.
        platformMetrics: { [platform]: { metrics, fetchedAt: '2026-11-11T00:00:00.000Z', basis: { impressions: 'views' } } },
      }) as unknown as ScheduledPost
    const accounts = [
      { id: 'acc-youtube', platform: 'youtube' },
      { id: 'acc-tiktok', platform: 'tiktok' },
    ] as unknown as SocialAccount[]
    const report = assemblePerformance(
      [doc('yt', 'youtube', { likes: 40, comments: 2, impressions: 1000 }), doc('tt', 'tiktok', { likes: 10, comments: 1, shares: 400, impressions: 800 })],
      accounts,
      { from: new Date(0), to: new Date(8.64e15) },
    )
    const cmp = compareVersions(report.rows)!
    // YouTube has no shares endpoint, so TikTok's 400 shares do not decide it.
    expect(cmp.comparedOn).toEqual(['likes', 'comments'])
    expect(cmp.winner?.platform).toBe('youtube')
    expect(cmp.ratio).toBe(3.8)
  })
})

function madeShare(score: number) {
  return Math.round((score / 670) * 1000) / 10
}

describe('networkWins', () => {
  const post = (campaignId: string, yt: number, tt: number) => [
    version(`${campaignId}-yt`, 'youtube', { likes: yt }, { campaignId }),
    version(`${campaignId}-tt`, 'tiktok', { likes: tt }, { campaignId }),
  ]

  it('counts which network did best per post and its median lead', () => {
    const wins = networkWins([...post('a', 30, 10), ...post('b', 50, 10), ...post('c', 10, 20), ...post('d', 40, 20)])
    expect(wins.comparedPosts).toBe(4)
    expect(wins.enoughData).toBe(true)
    expect(wins.leader).toMatchObject({ platform: 'youtube', wins: 3, comparedPosts: 4, winRate: 75, medianRatio: 3 })
    expect(wins.platforms.find((p) => p.platform === 'tiktok')).toMatchObject({ wins: 1, comparedPosts: 4, medianRatio: 2 })
    expect(wins.summary).toBe('youtube did best on 3 of 4 posts that went out on several networks, by a median 3x the runner-up.')
  })

  it('leaves out posts on one network, and two accounts on the same network', () => {
    const wins = networkWins([
      version('solo', 'youtube', { likes: 5 }, { campaignId: 's' }),
      version('li1', 'linkedin', { likes: 5 }, { campaignId: 'two' }),
      version('li2', 'linkedin', { likes: 50 }, { campaignId: 'two' }),
      version('plain', 'x', { likes: 1 }, { campaignId: undefined }),
    ])
    expect(wins.comparedPosts).toBe(0)
    expect(wins.leader).toBeNull()
    expect(wins.summary).toMatch(/nothing to compare/)
  })

  it('names no leader on a tie, and says when there is too little to go on', () => {
    const wins = networkWins([...post('a', 30, 10), ...post('b', 10, 30)])
    expect(wins.leader).toBeNull()
    expect(wins.enoughData).toBe(false)
    expect(wins.needed).toBe(MIN_COMPARED_POSTS)
    expect(wins.summary).toMatch(/each did best on 1 of 2/)
  })

  it('counts posts whose versions have no metrics yet as unranked', () => {
    const wins = networkWins([
      version('a', 'youtube', { likes: null }, { campaignId: 'n' }),
      version('b', 'tiktok', { likes: null }, { campaignId: 'n' }),
    ])
    expect(wins.unranked).toBe(1)
    expect(wins.comparedPosts).toBe(0)
  })

  it('is in get_performance findings, and its leader is a digest line', () => {
    const rows = [...post('a', 30, 10), ...post('b', 50, 10), ...post('c', 40, 20)]
    const findings = computeFindings({
      report: { window: { from: 'a', to: 'b' }, accounts: [], platforms: [], rows, rowCount: rows.length, degradedRows: 0 },
      followerRows: [],
      accounts: [],
      bestTimes: new Map(),
      caps: new Map(),
      timezone: 'UTC',
      previousWindow: null,
      window: { from: '2026-11-01', to: '2026-11-18', days: 18 },
    })
    expect(findings.networkWins.leader?.platform).toBe('youtube')
    expect(findings.digest.lines).toContain(findings.networkWins.summary)
  })
})
