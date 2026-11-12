/**
 * Link clicks, profile visits, follows and watch time, end to end: what each
 * fetcher maps, what the capability table says about it, how the guard and the
 * rollup treat a counter that first appears on a post that is already being
 * tracked, and how the read model shows a field a post's type cannot have.
 */
import { fetchXMetrics } from '@/lib/platforms/x/metrics'
import { fetchLinkedInMetrics, wantsDailyQueries } from '@/lib/platforms/linkedin/metrics'
import { LINKEDIN_API_VERSION } from '@/lib/platforms/linkedin/api-version'
import { fetchFacebookMetrics, linkClicksFrom } from '@/lib/platforms/facebook/metrics'
import { fetchPinterestMetrics, PINTEREST_ANALYTICS_WINDOW_DAYS } from '@/lib/platforms/pinterest/metrics'
import { applyMonotonicGuard, postHasVideo } from '@/lib/services/metrics-refresh-service'
import { dailyDelta } from '@/lib/metrics/daily-delta'
import { buildMetricCells } from '@/lib/metrics/build-cells'
import { capabilityFor, capabilityVariantFor } from '@/lib/metrics/capabilities'
import { averageWatchSeconds, measured, unreadable } from '@/lib/metrics/metric-model'
import { METRICS_MAX_AGE_DAYS, UNMEASURED_RETRY_PLATFORMS } from '@/lib/metrics/refresh-cadence'
import { summarise, type PerformanceRow } from '@/lib/metrics/performance'
import { summariseKpis, kpiDeltas } from '@/lib/metrics/analytics-summary'
import { buildAnalyticsCsv } from '@/lib/metrics/analytics-csv'
import { formatDuration } from '@/lib/metrics/format-duration'
import type { PlatformMetrics, PostMetrics, SocialAccount } from '@/types/database'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))
jest.mock('@/lib/platforms/x/token', () => ({ refreshXToken: jest.fn(), isXTokenExpired: () => false }))
jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ isTokenExpired: () => false }))

const account = { accountName: 'acct', accountId: 'org1', accessToken: 'tok' } as unknown as SocialAccount
const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => '' })
const fail = (status: number) => ({ ok: false, status, json: async () => ({}), text: async () => 'err' })

function respond(...responses: unknown[]) {
  const fn = jest.fn()
  for (const r of responses) fn.mockResolvedValueOnce(r)
  global.fetch = fn as unknown as typeof fetch
  return fn
}
const urls = (fn: jest.Mock) => fn.mock.calls.map((c) => String(c[0]))

afterEach(() => jest.resetAllMocks())

describe('X', () => {
  it('maps url_link_clicks and user_profile_clicks from non_public_metrics', async () => {
    respond(ok({ data: {
      public_metrics: { like_count: 1, reply_count: 0, retweet_count: 0, quote_count: 0, bookmark_count: 0 },
      non_public_metrics: { impression_count: 900, url_link_clicks: 12, user_profile_clicks: 5 },
    } }))
    const r = await fetchXMetrics(account, 't1')
    expect(r.linkClicks).toBe(12)
    expect(r.profileVisits).toBe(5)
  })

  it('leaves them absent, never 0, without non_public_metrics', async () => {
    respond(ok({ data: { public_metrics: { like_count: 1, reply_count: 0, retweet_count: 0 } } }))
    const r = await fetchXMetrics(account, 't1')
    expect(r.linkClicks).toBeUndefined()
    expect(r.profileVisits).toBeUndefined()
  })

  it('stores quotes on their own and keeps shares as reposts + quotes', async () => {
    respond(ok({ data: { public_metrics: { like_count: 4, reply_count: 1, retweet_count: 3, quote_count: 2, bookmark_count: 0 } } }))
    const r = await fetchXMetrics(account, 't1')
    // `shares` keeps the meaning every stored X post has had.
    expect(r.shares).toBe(5)
    expect(r.quotes).toBe(2)
    expect(capabilityFor('x', 'quotes', 'x:basic')?.supported).toBe(true)
    expect(capabilityFor('linkedin', 'quotes')).toBeUndefined()
  })

  it('leaves quotes absent when X did not send a count', async () => {
    respond(ok({ data: { public_metrics: { like_count: 1, reply_count: 0, retweet_count: 0 } } }))
    expect((await fetchXMetrics(account, 't1')).quotes).toBeUndefined()
  })

  it('takes a first quote count on a tracked post as a rebase, not a day of quotes', () => {
    const previous = { likes: 4, comments: 1, shares: 5, impressions: 0 } as PostMetrics
    const fetched = { likes: 4, comments: 1, shares: 5, impressions: 0, quotes: 2 }
    const guarded = applyMonotonicGuard(fetched, previous, { platform: 'x', variant: 'x:basic' })
    expect(guarded.metrics.quotes).toBe(2)
    expect(guarded.rebasedFields).toContain('quotes')
  })

  it('calls them elevated-scope on a basic read, like impressions', () => {
    const cap = capabilityFor('x', 'linkClicks', 'x:basic')
    expect(cap?.supported === false && cap.reason).toBe('requires_elevated_scope')
    expect(capabilityFor('x', 'profileVisits', 'x:elevated')?.supported).toBe(true)
  })
})

describe('LinkedIn', () => {
  const personal = { ...account, accountType: 'personal' } as SocialAccount
  const counts = (...n: number[]) => n.map((c) => ok({ elements: [{ count: c }] }))

  it('sends the shared version header', async () => {
    const fn = respond(...counts(1, 1, 1, 1))
    await fetchLinkedInMetrics(personal, 'urn:li:share:1', {
      previous: { fetchedAt: new Date('2026-10-20T01:00:00Z') },
      now: new Date('2026-10-20T07:00:00Z'),
    })
    expect(fn.mock.calls[0][1].headers['LinkedIn-Version']).toBe(LINKEDIN_API_VERSION)
    expect(Number(LINKEDIN_API_VERSION)).toBeGreaterThanOrEqual(202604)
  })

  it('reads the five daily query types on the first read of a day and maps them', async () => {
    const fn = respond(...counts(5, 2, 300, 1, 210, 4, 7, 3, 9))
    const r = await fetchLinkedInMetrics(personal, 'urn:li:share:1', {
      previous: { fetchedAt: new Date('2026-10-19T20:00:00Z') },
      now: new Date('2026-10-20T01:00:00Z'),
    })
    const q = urls(fn).map((u) => new URL(u).searchParams.get('queryType'))
    expect(q).toEqual([
      'REACTION', 'COMMENT', 'IMPRESSION', 'RESHARE',
      'MEMBERS_REACHED', 'POST_SAVE', 'LINK_CLICKS', 'FOLLOWER_GAINED_FROM_CONTENT', 'PROFILE_VIEW_FROM_CONTENT',
    ])
    expect(r).toMatchObject({ likes: 5, impressions: 300, reach: 210, saves: 4, linkClicks: 7, follows: 3, profileVisits: 9 })
    expect(r.basis).toEqual({ impressions: 'impressions', reach: 'reach' })
    expect(r.unavailable).toBeUndefined()
  })

  it('skips them on a later read the same day, leaving the fields absent', async () => {
    const fn = respond(...counts(5, 2, 300, 1))
    const r = await fetchLinkedInMetrics(personal, 'urn:li:share:1', {
      previous: { fetchedAt: new Date('2026-10-20T01:00:00Z') },
      now: new Date('2026-10-20T13:00:00Z'),
    })
    expect(fn).toHaveBeenCalledTimes(4)
    expect(r.reach).toBeUndefined()
    expect(r.linkClicks).toBeUndefined()
  })

  it('reads them on the very first read', () => {
    expect(wantsDailyQueries({})).toBe(true)
  })

  it('lists a failed daily query as unavailable without failing the read', async () => {
    respond(...counts(5, 2, 300, 1), fail(429), ...counts(4, 7, 3, 9))
    const r = await fetchLinkedInMetrics(personal, 'urn:li:share:1')
    expect(r.unavailable).toEqual(['reach'])
    expect(r.saves).toBe(4)
  })

  it('maps uniqueImpressionsCount to reach on an organization post, only when present', async () => {
    const org = { ...account, accountType: 'organization' } as SocialAccount
    respond(ok({ elements: [{ totalShareStatistics: { impressionCount: 50, uniqueImpressionsCount: 40, clickCount: 2 } }] }))
    expect((await fetchLinkedInMetrics(org, 'urn:li:share:1')).reach).toBe(40)
    respond(ok({ elements: [{ totalShareStatistics: { impressionCount: 50, clickCount: 2 } }] }))
    expect((await fetchLinkedInMetrics(org, 'urn:li:share:1')).reach).toBeUndefined()
  })

  it('has no saves, link clicks, follows or profile visits for an organization', () => {
    for (const f of ['saves', 'linkClicks', 'follows', 'profileVisits'] as const) {
      expect(capabilityFor('linkedin', f, 'linkedin:organization')?.supported).toBe(false)
      expect(capabilityFor('linkedin', f, 'linkedin:personal')?.supported).toBe(true)
    }
    expect(capabilityFor('linkedin', 'watchTimeSeconds')?.supported).toBe(false)
  })
})

describe('Facebook', () => {
  it('asks for post_clicks_by_type in the same call and maps its link clicks', async () => {
    const fn = respond(ok({ data: [
      { name: 'post_clicks', values: [{ value: 10 }] },
      { name: 'post_clicks_by_type', values: [{ value: { 'link clicks': 6, 'other clicks': 4 } }] },
      { name: 'post_reactions_by_type_total', values: [{ value: { like: 1 } }] },
    ] }), ok({}))
    const r = await fetchFacebookMetrics(account, 'page_post')
    // The insights call, then the separate views-and-shares call.
    expect(fn).toHaveBeenCalledTimes(2)
    expect(urls(fn)[0]).toContain('post_clicks_by_type')
    expect(urls(fn)[0]).not.toContain('post_media_view')
    expect(r.linkClicks).toBe(6)
  })

  const insights = () => ok({ data: [
    { name: 'post_total_media_view_unique', period: 'lifetime', values: [{ value: 120 }] },
    { name: 'post_clicks', values: [{ value: 5 }] },
    { name: 'post_reactions_by_type_total', values: [{ value: { like: 2 } }] },
  ] })

  it('reads views and shares in a second call and declares the views basis', async () => {
    const fn = respond(insights(), ok({ shares: { count: 4 }, insights: { data: [
      { name: 'post_media_view', period: 'lifetime', values: [{ value: 310 }] },
    ] } }))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(decodeURIComponent(urls(fn)[1])).toContain('fields=shares,insights.metric(post_media_view)')
    expect(r).toMatchObject({ impressions: 310, shares: 4, reach: 120, likes: 2 })
    expect(r.basis).toEqual({ reach: 'reach', impressions: 'views' })
    expect(capabilityVariantFor('facebook', undefined, r)).toBe('facebook:page_post_extended')
    expect(r.unavailable).toBeUndefined()
  })

  it('reads the comment count on the views call and supports comments for that read', async () => {
    const fn = respond(insights(), ok({ shares: { count: 4 }, comments: { data: [], summary: { total_count: 7 } }, insights: { data: [
      { name: 'post_media_view', period: 'lifetime', values: [{ value: 310 }] },
    ] } }))
    const r = await fetchFacebookMetrics(account, 'page_post')
    // Added to the existing request, not a request of its own.
    expect(fn).toHaveBeenCalledTimes(2)
    expect(decodeURIComponent(urls(fn)[1])).toContain('comments.limit(0).summary(true)')
    expect(r.comments).toBe(7)
    const variant = capabilityVariantFor('facebook', undefined, r)
    expect(variant).toBe('facebook:page_post_comments')
    expect(capabilityFor('facebook', 'comments', variant)?.supported).toBe(true)
    expect(capabilityFor('facebook', 'shares', variant)?.supported).toBe(true)
  })

  it('asks again without comments when the token may not read them, keeping views and shares', async () => {
    const fn = respond(insights(), fail(400), ok({ shares: { count: 4 }, insights: { data: [
      { name: 'post_media_view', period: 'lifetime', values: [{ value: 310 }] },
    ] } }))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(fn).toHaveBeenCalledTimes(3)
    expect(decodeURIComponent(urls(fn)[2])).not.toContain('comments')
    expect(r).toMatchObject({ impressions: 310, shares: 4 })
    // Not read is absent, never a 0.
    expect('comments' in r).toBe(false)
    expect(capabilityVariantFor('facebook', undefined, r)).toBe('facebook:page_post_extended')
  })

  it('does not take an old placeholder 0 carried forward as a comment count', () => {
    const read = { reach: 120, comments: 0, basis: { reach: 'reach', impressions: 'views' } as const }
    expect(capabilityVariantFor('facebook', undefined, { ...read, degradedFields: ['comments'] })).toBe('facebook:page_post_extended')
    expect(capabilityVariantFor('facebook', undefined, read)).toBe('facebook:page_post_comments')
  })

  it('stores a first comment count as a rebase, and an unread one as nothing', () => {
    const previous = { likes: 2, comments: 0, shares: 4, impressions: 300, reach: 120 } as PostMetrics
    const variant = 'facebook:page_post_comments' as const
    const read = applyMonotonicGuard({ likes: 2, comments: 7, shares: 4, impressions: 310, reach: 120 }, { ...previous }, {
      platform: 'facebook',
      variant,
      previousDegraded: ['comments'],
    })
    expect(read.metrics.comments).toBe(7)
    expect(read.rebasedFields).toContain('comments')
    const unread = applyMonotonicGuard({ likes: 2, shares: 4, impressions: 310, reach: 120 }, undefined, {
      platform: 'facebook',
      variant: 'facebook:page_post_extended',
    })
    expect('comments' in unread.metrics).toBe(false)
  })

  it('reads a missing shares field on an answered call as 0, never as unknown', async () => {
    respond(insights(), ok({ insights: { data: [{ name: 'post_media_view', period: 'lifetime', values: [{ value: 9 }] }] } }))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(r.shares).toBe(0)
    expect(capabilityVariantFor('facebook', undefined, r)).toBe('facebook:page_post_extended')
  })

  it('keeps the insights numbers and leaves views and shares unsupported when the second call fails', async () => {
    respond(insights(), fail(400), fail(400))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(r).toMatchObject({ reach: 120, likes: 2 })
    expect(r.basis).toEqual({ reach: 'reach' })
    const variant = capabilityVariantFor('facebook', undefined, r)
    expect(variant).toBe('facebook:page_post')
    expect(capabilityFor('facebook', 'impressions', variant)?.supported).toBe(false)
    expect(capabilityFor('facebook', 'shares', variant)?.supported).toBe(false)
  })

  it('reads a missing key as 0 only when the breakdown is complete', () => {
    expect(linkClicksFrom({ 'other clicks': 4 }, 4)).toBe(0)
    expect(linkClicksFrom({ 'other clicks': 4 }, 9)).toBeNull()
    expect(linkClicksFrom(null, 4)).toBeNull()
  })
})

describe('Pinterest', () => {
  const summary = { IMPRESSION: 70, PIN_CLICK: 5, SAVE: 3, OUTBOUND_CLICK: 8, PROFILE_VISIT: 2, USER_FOLLOW: 1 }

  it('maps outbound clicks, profile visits and follows', async () => {
    const fn = respond(ok({ id: 'p1' }), ok({ all: { summary_metrics: summary } }))
    const r = await fetchPinterestMetrics(account, 'p1', { isVideo: false })
    expect(urls(fn)[1]).toContain('metric_types=IMPRESSION,PIN_CLICK,SAVE,OUTBOUND_CLICK,PROFILE_VISIT,USER_FOLLOW')
    expect(r).toMatchObject({ linkClicks: 8, profileVisits: 2, follows: 1, clicks: 5 })
    expect(r.unavailable).toBeUndefined()
    expect(r.inapplicable).toBeUndefined()
  })

  it('never asks a video pin for the profile metrics its enum lacks', async () => {
    const fn = respond(ok({ id: 'p1' }), ok({ all: { summary_metrics: summary } }))
    const r = await fetchPinterestMetrics(account, 'p1', { isVideo: true })
    expect(urls(fn)[1]).not.toContain('PROFILE_VISIT')
    expect(urls(fn)[1]).not.toContain('USER_FOLLOW')
    expect(r.linkClicks).toBe(8)
    expect(r.profileVisits).toBeUndefined()
    expect(r.inapplicable).toEqual(['profileVisits', 'follows'])
  })

  it('retries a refused standard set as a video pin, keeping the old three', async () => {
    const fn = respond(ok({ id: 'p1' }), fail(400), ok({ all: { summary_metrics: summary } }))
    const r = await fetchPinterestMetrics(account, 'p1')
    expect(fn).toHaveBeenCalledTimes(3)
    expect(r.impressions).toBe(70)
    expect(r.saves).toBe(3)
    expect(r.inapplicable).toEqual(['profileVisits', 'follows'])
    expect(r.unavailable).toBeUndefined()
  })

  it('reads a window that covers every pin the refresh still reads', () => {
    // If this fails, Pinterest counters are windowed for some reads and the
    // rollup would diff a shrinking number as though it were a lifetime.
    expect(PINTEREST_ANALYTICS_WINDOW_DAYS).toBeGreaterThanOrEqual(METRICS_MAX_AGE_DAYS)
    expect(UNMEASURED_RETRY_PLATFORMS).not.toContain('pinterest')
    expect(PINTEREST_ANALYTICS_WINDOW_DAYS).toBeLessThanOrEqual(90)
  })
})

describe('applyMonotonicGuard with a new field', () => {
  const stored: PostMetrics = { likes: 3, comments: 0, shares: 0, impressions: 500 }

  it('rebases a field appearing for the first time on a tracked post', () => {
    const { metrics, rebasedFields, degradedFields } = applyMonotonicGuard(
      { likes: 3, comments: 0, shares: 0, impressions: 520, linkClicks: 40 },
      stored,
      { platform: 'x', variant: 'x:elevated' },
    )
    expect(metrics.linkClicks).toBe(40)
    expect(rebasedFields).toEqual(['linkClicks'])
    expect(degradedFields).toEqual([])
  })

  it('counts it normally on a brand-new post and on the next read', () => {
    const first = applyMonotonicGuard({ likes: 0, comments: 0, shares: 0, impressions: 5, linkClicks: 2 }, undefined, { platform: 'x' })
    expect(first.rebasedFields).toEqual([])
    const next = applyMonotonicGuard(
      { likes: 0, comments: 0, shares: 0, impressions: 9, linkClicks: 4 },
      first.metrics,
      { platform: 'x', variant: 'x:elevated' },
    )
    expect(next.rebasedFields).toEqual([])
    expect(next.metrics.linkClicks).toBe(4)
  })

  it('carries a field a read skipped forward without calling it degraded', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 4, comments: 0, shares: 0, impressions: 600 },
      { ...stored, reach: 300, saves: 2 },
      { platform: 'linkedin', variant: 'linkedin:personal' },
    )
    expect(metrics.reach).toBe(300)
    expect(metrics.saves).toBe(2)
    expect(degradedFields).toEqual([])
  })

  it('writes nothing and degrades nothing for an inapplicable field', () => {
    const { metrics, degradedFields } = applyMonotonicGuard(
      { likes: 4, comments: 0, shares: 0, impressions: 600, inapplicable: ['watchTimeSeconds'] },
      stored,
      { platform: 'instagram' },
    )
    expect(metrics.watchTimeSeconds).toBeUndefined()
    expect(degradedFields).toEqual([])
  })
})

describe('dailyDelta', () => {
  it('books 0, not a lifetime, for a field the baseline never had', () => {
    const d = dailyDelta(
      { likes: 5, comments: 0, shares: 0, impressions: 100, follows: 30 },
      { likes: 4, comments: 0, shares: 0, impressions: 90 },
    )
    expect(d.likes).toBe(1)
    expect(d.follows).toBe(0)
  })

  it('diffs it once both snapshots have it, and counts a new post in full', () => {
    expect(dailyDelta(
      { likes: 0, comments: 0, shares: 0, impressions: 0, linkClicks: 9 },
      { likes: 0, comments: 0, shares: 0, impressions: 0, linkClicks: 4 },
    ).linkClicks).toBe(5)
    expect(dailyDelta({ likes: 1, comments: 0, shares: 0, impressions: 3, linkClicks: 2 }, undefined).linkClicks).toBe(2)
  })

  it('zeroes a rebased field and leaves an unreported one absent', () => {
    const d = dailyDelta(
      { likes: 0, comments: 0, shares: 0, impressions: 50, watchTimeSeconds: 900 },
      { likes: 0, comments: 0, shares: 0, impressions: 10, watchTimeSeconds: 100 },
      new Set(['watchTimeSeconds']),
    )
    expect(d.watchTimeSeconds).toBe(0)
    expect('profileVisits' in d).toBe(false)
  })
})

describe('read model', () => {
  const row = (over: Partial<PlatformMetrics>): PlatformMetrics =>
    ({ metrics: { likes: 1, comments: 0, shares: 0, impressions: 100 }, fetchedAt: '2026-10-20T00:00:00.000Z', platformPostId: 'm', ...over }) as unknown as PlatformMetrics

  it('shows an inapplicable field as not available for the type', () => {
    const cells = buildMetricCells('instagram', row({ inapplicableFields: ['watchTimeSeconds'] }))
    expect(cells.watchTimeSeconds).toEqual({ value: null, state: 'unsupported', reason: 'not_available_for_type' })
  })

  it('shows a withheld Instagram field with no placeholder as awaiting permission', () => {
    const cells = buildMetricCells('instagram', row({ degradedFields: ['follows'] }))
    expect(cells.follows.state).toBe('awaiting_permission')
  })

  it('labels a reach cell as reach even where the headline is impressions', () => {
    const cells = buildMetricCells('linkedin', row({ metrics: { likes: 1, comments: 0, shares: 0, impressions: 100, reach: 80 } as PostMetrics }), 'linkedin:personal')
    expect(cells.reach.basis).toBe('reach')
    expect(cells.impressions.basis).toBe('impressions')
  })

  it('derives average watch time over views only', () => {
    expect(averageWatchSeconds(measured(600), measured(100, { basis: 'views' }))).toBe(6)
    expect(averageWatchSeconds(measured(600), measured(100, { basis: 'impressions' }))).toBeNull()
    expect(averageWatchSeconds(unreadable(600), measured(100, { basis: 'views' }))).toBeNull()
  })

  it('does not count a field a read post predates as something to fix', () => {
    const cells = buildMetricCells('linkedin', row({}), 'linkedin:personal')
    const rows = [{ postId: 'p', platform: 'linkedin', text: '', publishedAt: null, metrics: cells, engagement: 1, rate: 1, degraded: [] } as PerformanceRow]
    expect(cells.linkClicks.state).toBe('never_fetched')
    expect(summarise(rows)[0].skipped).toBe(0)
  })
})

describe('analytics surfaces', () => {
  const summary = (platform: string, totals: Record<string, number | null>) =>
    ({ platform, postCount: 1, totals, engagement: null, rate: null, skipped: 0, syncedAt: null, oldestAsOf: null })

  it('sums action counters across the platforms that measured them, and names them', () => {
    const kpis = summariseKpis([summary('linkedin', { linkClicks: 7, follows: 2 }), summary('x', { linkClicks: 3 })])
    expect(kpis.actions.linkClicks).toEqual({ total: 10, platforms: ['linkedin', 'x'], reportable: true })
    expect(kpis.actions.follows.total).toBe(2)
    expect(kpis.actions.profileVisits.total).toBeNull()
    expect(kpis.actions.profileVisits.reportable).toBe(true)
  })

  it('hides an action no platform in view can report', () => {
    const kpis = summariseKpis([summary('tiktok', {})])
    expect(kpis.actions.follows.reportable).toBe(false)
  })

  it('compares an action only when the same platforms counted it', () => {
    const cur = summariseKpis([summary('linkedin', { linkClicks: 20 }), summary('x', { linkClicks: 10 })])
    const same = summariseKpis([summary('linkedin', { linkClicks: 10 }), summary('x', { linkClicks: 5 })])
    const fewer = summariseKpis([summary('linkedin', { linkClicks: 10 })])
    expect(kpiDeltas(cur, same).actions.linkClicks).toEqual({ kind: 'percent', value: 1 })
    expect(kpiDeltas(cur, fewer).actions.linkClicks).toBeNull()
  })

  it('sums watch time across the platforms that measured it, and compares like with like', () => {
    const cur = summariseKpis([summary('youtube', { watchTimeSeconds: 900 }), summary('instagram', { watchTimeSeconds: 300 })])
    expect(cur.watchTime).toEqual({ total: 1200, platforms: ['youtube', 'instagram'], reportable: true })
    const prev = summariseKpis([summary('youtube', { watchTimeSeconds: 400 }), summary('instagram', { watchTimeSeconds: 200 })])
    expect(kpiDeltas(cur, prev).watchTime).toEqual({ kind: 'percent', value: 1 })
    expect(kpiDeltas(cur, summariseKpis([summary('youtube', { watchTimeSeconds: 400 })])).watchTime).toBeNull()
    expect(summariseKpis([summary('x', {})]).watchTime.reportable).toBe(false)
  })

  it('exports the new counters, blank when not measured', () => {
    const csv = buildAnalyticsCsv([{
      postId: 'p', platform: 'instagram', text: 't', publishedAt: null, engagement: null, rate: null, degraded: [],
      avgWatchTimeSeconds: 6,
      metrics: { follows: measured(4), watchTimeSeconds: measured(600), linkClicks: { value: null, state: 'unsupported' } } as unknown as PerformanceRow['metrics'],
    }])
    const [header, line] = csv.split('\n')
    const cols = header.split(',')
    const cells = line.split(',')
    expect(cells[cols.indexOf('follows')]).toBe('"4"')
    expect(cells[cols.indexOf('watch_time_seconds')]).toBe('"600"')
    expect(cells[cols.indexOf('avg_watch_time_seconds')]).toBe('"6"')
    expect(cells[cols.indexOf('link_clicks')]).toBe('')
  })

  it('formats watch time as a duration', () => {
    expect(formatDuration(45)).toBe('45s')
    expect(formatDuration(725)).toBe('12m 5s')
    expect(formatDuration(12000)).toBe('3h 20m')
  })
})

describe('postHasVideo', () => {
  it('reads the media extensions, and admits when it cannot tell', () => {
    expect(postHasVideo({ content: { text: '', mediaUrls: ['https://x/a.mp4?t=1'] } })).toBe(true)
    expect(postHasVideo({ content: { text: '', mediaUrls: ['https://x/a.jpg'] } })).toBe(false)
    expect(postHasVideo({ content: { text: '' } })).toBe(false)
    expect(postHasVideo({ content: { text: '', mediaUrls: ['https://x/blob'] } })).toBeUndefined()
  })
})
