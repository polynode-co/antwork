/**
 * The monthly client report builder (`lib/client-links/report.ts`): month
 * edges in the workspace's zone, the default month, the comparison window,
 * deltas, the best day, top posts, the per-network breakdown and its
 * comparability rule, and an empty month.
 */
import type { ScheduledPost, SocialAccount } from '@/types/database'
import { reachBasisFor } from '@/lib/metrics/capabilities'
import {
  buildClientReport,
  defaultReportMonth,
  monthBounds,
  parseReportMonth,
  recentMonths,
  reportWindow,
} from '@/lib/client-links/report'

const accounts = [
  { id: 'ig', platform: 'instagram', accountHandle: 'nighthawk', isActive: true },
  { id: 'tt', platform: 'tiktok', accountHandle: 'nighthawk.tt', isActive: true },
  { id: 'li', platform: 'linkedin', accountHandle: 'nighthawk-li', isActive: true },
] as unknown as SocialAccount[]

let seq = 0
function post(accountId: string, platform: string, publishedAt: string, m: Record<string, number>): ScheduledPost {
  seq += 1
  return {
    id: `p${seq}`,
    workspaceId: 'ws1',
    accountId,
    platform,
    status: 'published',
    publishedAt: new Date(publishedAt),
    content: { text: `post ${seq}`, mediaUrls: [] },
    platformMetrics: {
      [platform]: {
        metrics: m,
        fetchedAt: new Date('2026-11-01T00:00:00Z'),
        platformPostId: `x${seq}`,
        // TikTok reads as measured only when the fetcher declared the views basis (`tiktok:elevated`).
        ...(platform === 'tiktok' ? { basis: { impressions: 'views' } } : {}),
      },
    },
  } as unknown as ScheduledPost
}

describe('months', () => {
  it('bounds a month in the workspace zone', () => {
    const { start, end } = monthBounds('2026-10', 'Europe/Madrid')
    // CEST (+2) on the 1st of October, CET (+1) on the 1st of November.
    expect(start.toISOString()).toBe('2026-09-30T22:00:00.000Z')
    expect(end.toISOString()).toBe('2026-10-31T23:00:00.000Z')
    expect(monthBounds('2026-12', 'UTC').end.toISOString()).toBe('2027-01-01T00:00:00.000Z')
  })

  it('falls back to UTC for an unknown zone', () => {
    expect(monthBounds('2026-10', 'Mars/Olympus').start.toISOString()).toBe('2026-10-01T00:00:00.000Z')
  })

  it('opens on the month just closed for the first three days, then on the month to date', () => {
    expect(defaultReportMonth(Date.UTC(2026, 10, 3, 12), 'UTC')).toBe('2026-10')
    expect(defaultReportMonth(Date.UTC(2026, 10, 4, 12), 'UTC')).toBe('2026-11')
    // Still the 3rd in Los Angeles while it is the 4th in UTC.
    expect(defaultReportMonth(Date.UTC(2026, 10, 4, 3), 'America/Los_Angeles')).toBe('2026-10')
  })

  it('offers the last 12 months and nothing else', () => {
    const now = Date.UTC(2026, 9, 28)
    const months = recentMonths(now, 'UTC')
    expect(months).toHaveLength(12)
    expect(months[0]).toBe('2026-10')
    expect(months[11]).toBe('2025-11')
    expect(parseReportMonth('2026-01', now, 'UTC')).toBe('2026-01')
    expect(parseReportMonth('2025-10', now, 'UTC')).toBeNull()
    expect(parseReportMonth('2026-11', now, 'UTC')).toBeNull()
    expect(parseReportMonth('2026-13', now, 'UTC')).toBeNull()
    expect(parseReportMonth(['2026-10'], now, 'UTC')).toBeNull()
  })

  it('compares a closed month with the whole month before, capped at its end', () => {
    const w = reportWindow('2026-10', Date.UTC(2026, 10, 5), 'UTC')
    expect(w.partial).toBe(false)
    expect(w.previousFrom.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(w.previousTo.toISOString()).toBe('2026-10-01T00:00:00.000Z')
  })

  it('compares the month to date with as many days of the month before', () => {
    const now = Date.UTC(2026, 9, 15)
    const w = reportWindow('2026-10', now, 'UTC')
    expect(w.partial).toBe(true)
    expect(w.to.getTime()).toBe(now)
    expect(w.previousTo.toISOString()).toBe('2026-09-15T00:00:00.000Z')
  })
})

describe('buildClientReport', () => {
  const NOW = Date.UTC(2026, 10, 5)
  const OCT = { month: '2026-10', now: NOW, timeZone: 'UTC' }

  it('reports nothing for an empty month', () => {
    const report = buildClientReport([], accounts, OCT)
    expect(report.posts).toEqual({ value: 0, change: 0 })
    expect(report.views.value).toBeNull()
    expect(report.engagements.value).toBeNull()
    expect(report.bestDay).toBeNull()
    expect(report.topPosts).toEqual([])
    expect(report.networks).toEqual([])
  })

  it('counts the month only, and the change against the month before', () => {
    const posts = [
      post('ig', 'instagram', '2026-10-02T10:00:00Z', { impressions: 1000, likes: 50, comments: 5, shares: 5 }),
      post('ig', 'instagram', '2026-10-09T10:00:00Z', { impressions: 3000, likes: 100, comments: 10, shares: 10 }),
      post('ig', 'instagram', '2026-09-10T10:00:00Z', { impressions: 2000, likes: 50, comments: 0, shares: 0 }),
      // Next month: outside both windows.
      post('ig', 'instagram', '2026-11-02T10:00:00Z', { impressions: 9999, likes: 999, comments: 0, shares: 0 }),
    ]
    const report = buildClientReport(posts, accounts, OCT)
    expect(report.posts).toEqual({ value: 2, change: 1 })
    expect(report.views.value).toBe(4000)
    expect(report.views.basis).toBe(reachBasisFor('instagram'))
    expect(report.views.change).toBeCloseTo(1) // 4000 vs 2000
    expect(report.engagements.value).toBe(180)
    expect(report.engagements.change).toBeCloseTo(180 / 50 - 1)
    expect(report.rows).toHaveLength(2)
    expect(report.accountLabels).toEqual({ ig: 'nighthawk' })
  })

  it('never adds impressions to views: the other measure is named and left out', () => {
    const posts = [
      post('tt', 'tiktok', '2026-10-02T10:00:00Z', { impressions: 9000, likes: 10, comments: 0, shares: 0 }),
      post('li', 'linkedin', '2026-10-03T10:00:00Z', { impressions: 500, likes: 10, comments: 0, shares: 0 }),
    ]
    // The premise of the test: the two networks count different things.
    expect(reachBasisFor('tiktok')).not.toBe(reachBasisFor('linkedin'))
    const report = buildClientReport(posts, accounts, OCT)
    expect(report.views.value).toBe(9000)
    expect(report.views.networks).toEqual(['tiktok'])
    expect(report.views.excluded).toEqual(['linkedin'])

    const [first, second] = report.networks
    expect(first).toMatchObject({ platform: 'tiktok', comparable: true, share: 1 })
    expect(second).toMatchObject({ platform: 'linkedin', value: 500, comparable: false, share: 0 })
  })

  it('gives no views change when the networks counted changed', () => {
    const posts = [
      post('ig', 'instagram', '2026-10-02T10:00:00Z', { impressions: 1000, likes: 1, comments: 0, shares: 0 }),
      post('tt', 'tiktok', '2026-10-02T10:00:00Z', { impressions: 1000, likes: 1, comments: 0, shares: 0 }),
      post('ig', 'instagram', '2026-09-02T10:00:00Z', { impressions: 1000, likes: 1, comments: 0, shares: 0 }),
    ]
    expect(reachBasisFor('instagram')).toBe(reachBasisFor('tiktok'))
    const report = buildClientReport(posts, accounts, OCT)
    expect(report.views.value).toBe(2000)
    expect(report.views.change).toBeNull()
  })

  it('finds the best weekday by mean engagement rate, with at least three posts', () => {
    // Thursdays (Oct 1, 8, 15) at 10%, Mondays (Oct 5, 12) at 50% but only two.
    const posts = [
      ...['01', '08', '15'].map((d) => post('ig', 'instagram', `2026-10-${d}T10:00:00Z`, { impressions: 100, likes: 10, comments: 0, shares: 0 })),
      ...['05', '12'].map((d) => post('ig', 'instagram', `2026-10-${d}T10:00:00Z`, { impressions: 100, likes: 50, comments: 0, shares: 0 })),
    ]
    const report = buildClientReport(posts, accounts, OCT)
    expect(report.bestDay).toEqual({ weekday: 4, posts: 3, rate: 10 })
  })

  it('reads the weekday in the workspace zone', () => {
    // 23:30 UTC on Wednesdays is Thursday in Madrid.
    const posts = ['07', '14', '21'].map((d) =>
      post('ig', 'instagram', `2026-10-${d}T23:30:00Z`, { impressions: 100, likes: 10, comments: 0, shares: 0 })
    )
    expect(buildClientReport(posts, accounts, { ...OCT, timeZone: 'Europe/Madrid' }).bestDay?.weekday).toBe(4)
    expect(buildClientReport(posts, accounts, OCT).bestDay?.weekday).toBe(3)
  })

  it('lists at most three top posts, each with its own measure', () => {
    const posts = [
      post('tt', 'tiktok', '2026-10-02T10:00:00Z', { impressions: 9000, likes: 300, comments: 0, shares: 20 }),
      post('tt', 'tiktok', '2026-10-03T10:00:00Z', { impressions: 1000, likes: 30, comments: 0, shares: 2 }),
      post('li', 'linkedin', '2026-10-04T10:00:00Z', { impressions: 500, likes: 40, comments: 4, shares: 1 }),
      post('li', 'linkedin', '2026-10-05T10:00:00Z', { impressions: 400, likes: 5, comments: 0, shares: 0 }),
      post('li', 'linkedin', '2026-10-06T10:00:00Z', { impressions: 300, likes: 3, comments: 0, shares: 0 }),
    ]
    const report = buildClientReport(posts, accounts, OCT)
    expect(report.topPosts).toHaveLength(3)
    const ids = report.topPosts.map((p) => p.postId)
    expect(new Set(ids).size).toBe(3)
    const tiktok = report.topPosts.find((p) => p.platform === 'tiktok')
    expect(tiktok).toMatchObject({ views: 9000, engagements: 320, basis: reachBasisFor('tiktok') })
    expect(report.topPosts.find((p) => p.platform === 'linkedin')?.engagements).toBe(45)
  })
})
