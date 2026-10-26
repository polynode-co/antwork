import { fetchXMetrics } from '@/lib/platforms/x/metrics'
import { fetchLinkedInMetrics } from '@/lib/platforms/linkedin/metrics'
import { fetchThreadsMetrics } from '@/lib/platforms/threads/metrics'
import { fetchTikTokMetrics } from '@/lib/platforms/tiktok/metrics'
import { fetchYouTubeMetrics } from '@/lib/platforms/youtube/metrics'
import { fetchFacebookMetrics } from '@/lib/platforms/facebook/metrics'
import { fetchPinterestMetrics } from '@/lib/platforms/pinterest/metrics'
import { CUMULATIVE_METRIC_FIELDS } from '@/lib/platforms/common/metrics-fetch'
import type { SocialAccount } from '@/types/database'

jest.mock('@/lib/platforms/x/token', () => ({ refreshXToken: jest.fn(), isXTokenExpired: () => false }))
jest.mock('@/lib/platforms/linkedin/token', () => ({ refreshLinkedInToken: jest.fn() }))
jest.mock('@/lib/platforms/threads/token', () => ({
  refreshThreadsToken: jest.fn(),
  isThreadsTokenExpired: () => false,
}))
jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: jest.fn() }))
jest.mock('@/lib/platforms/youtube/token', () => ({
  refreshYouTubeToken: jest.fn(),
  isYouTubeTokenExpired: () => false,
}))
jest.mock('@/lib/platforms/pinterest/token', () => ({ refreshPinterestToken: jest.fn() }))
jest.mock('@/lib/platforms/common/token-utils', () => ({ isTokenExpired: () => false }))

/**
 * A post the platform no longer returns is not a post nobody saw.
 *
 * Every fetcher here used to read an empty response — a deleted tweet, a
 * LinkedIn post gone from analytics, an empty `videos` list — as all-zero
 * counters, and two swallowed a failed insights call the same way. That left a
 * post reading 0 on every field for its whole 30 days, and a Facebook or
 * Pinterest 403 counted as a clean read.
 *
 * The contract: anything not established is listed in `unavailable`, with a
 * reason, so the monotonic guard keeps the last real value and the read model
 * shows "unreadable" instead of a zero.
 */

const account = {
  accountName: 'acct',
  accountId: 'org1',
  accessToken: 'tok',
} as unknown as SocialAccount

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) })
const fail = (status: number) => ({ ok: false, status, json: async () => ({}), text: async () => 'err' })

function respond(...responses: unknown[]) {
  const fn = jest.fn()
  for (const r of responses) fn.mockResolvedValueOnce(r)
  global.fetch = fn as unknown as typeof fetch
}

const ALL = [...CUMULATIVE_METRIC_FIELDS].sort()

afterEach(() => jest.resetAllMocks())

describe('a post the platform no longer returns', () => {
  it('X: 200 with no `data` is not_found, not zeros', async () => {
    respond(ok({ errors: [{ title: 'Not Found Error' }] }))
    const r = await fetchXMetrics(account, 't1')
    expect(r.unavailableReason).toBe('not_found')
    expect([...(r.unavailable ?? [])].sort()).toEqual(ALL)
  })

  // A second read on the same UTC day asks only the four core query types;
  // see `wantsDailyQueries`.
  const sameDay = { previous: { fetchedAt: new Date('2026-10-20T01:00:00Z') }, now: new Date('2026-10-20T07:00:00Z') }

  it('LinkedIn personal: empty on all four queries is not_found', async () => {
    respond(ok({ elements: [] }), ok({ elements: [] }), ok({ elements: [] }), ok({ elements: [] }))
    const r = await fetchLinkedInMetrics(
      { ...account, accountType: 'personal' } as SocialAccount,
      'urn:li:share:1',
      sameDay,
    )
    expect(r.unavailableReason).toBe('not_found')
  })

  it('LinkedIn personal: one empty query is still a real 0', async () => {
    respond(
      ok({ elements: [{ count: 5 }] }),
      ok({ elements: [{ count: 2 }] }),
      ok({ elements: [{ count: 300 }] }),
      ok({ elements: [] }),
    )
    const r = await fetchLinkedInMetrics(
      { ...account, accountType: 'personal' } as SocialAccount,
      'urn:li:share:1',
      sameDay,
    )
    expect(r.unavailable).toBeUndefined()
    expect(r.shares).toBe(0)
    expect(r.impressions).toBe(300)
  })

  it('LinkedIn organization: no element is not_found', async () => {
    respond(ok({ elements: [] }))
    const r = await fetchLinkedInMetrics(
      { ...account, accountType: 'organization' } as SocialAccount,
      'urn:li:share:1',
    )
    expect(r.unavailableReason).toBe('not_found')
  })

  it('TikTok: an empty videos list is not_found', async () => {
    respond(ok({ data: { videos: [] }, error: { code: 'ok' } }))
    const r = await fetchTikTokMetrics(account, 'v1')
    expect(r.unavailableReason).toBe('not_found')
  })

  it('TikTok: an error code in a 200 body throws instead of reading zeros', async () => {
    respond(ok({ data: {}, error: { code: 'access_token_invalid' } }))
    await expect(fetchTikTokMetrics(account, 'v1')).rejects.toThrow('(200)')
  })

  it('YouTube: an empty items list is not_found', async () => {
    respond(ok({ items: [] }))
    const r = await fetchYouTubeMetrics(account, 'y1')
    expect(r.unavailableReason).toBe('not_found')
  })

  it('Pinterest: a 404 on the pin is not_found', async () => {
    respond(fail(404))
    const r = await fetchPinterestMetrics(account, 'p1')
    expect(r.unavailableReason).toBe('not_found')
  })
})

describe('a field the platform did not report', () => {
  it('YouTube: hidden likes are unreadable, not 0', async () => {
    respond(ok({ items: [{ statistics: { viewCount: '40', commentCount: '1' } }] }),
      // The Analytics read for a channel that has not granted yt-analytics.readonly.
      { ok: false, status: 403, json: async () => ({ error: { code: 403, errors: [{ reason: 'insufficientPermissions' }] } }) },
    )
    const r = await fetchYouTubeMetrics(account, 'y1')
    expect(r.unavailable).toEqual(['likes'])
    expect(r.impressions).toBe(40)
  })

  it('Threads: a metric missing from `data` is unreadable, not 0', async () => {
    respond(ok({ data: [
      { name: 'views', values: [{ value: 90 }] },
      { name: 'likes', values: [{ value: 3 }] },
      { name: 'replies', values: [{ value: 1 }] },
      { name: 'reposts', values: [{ value: 0 }] },
    ] }))
    const r = await fetchThreadsMetrics(account, 'th1')
    // quotes missing → shares is half a sum, so not a reading
    expect(r.unavailable).toEqual(['shares'])
    expect(r.likes).toBe(3)
  })
})

describe('a failed insights call is not a clean read', () => {
  it('Facebook page post: insights 403 is unreadable with the status as reason', async () => {
    respond(fail(403))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(r.unavailableReason).toBe('insights_403')
    expect([...(r.unavailable ?? [])].sort()).toEqual(ALL)
  })

  it('Facebook page post: reach is reported as reach, never copied into impressions', async () => {
    respond(ok({ data: [
      { name: 'post_total_media_view_unique', period: 'lifetime', values: [{ value: 120 }] },
      // The per-day rows must not overwrite lifetime reach.
      { name: 'post_total_media_view_unique', period: 'day', values: [{ value: 7 }] },
      { name: 'post_clicks', values: [{ value: 4 }] },
      { name: 'post_reactions_by_type_total', values: [{ value: { like: 2, love: 1 } }] },
    ] }))
    const r = await fetchFacebookMetrics(account, 'page_post')
    expect(r.reach).toBe(120)
    expect(r.impressions).toBe(0)
    expect(r.likes).toBe(3)
    expect(r.unavailable).toBeUndefined()
  })

  it('Pinterest: analytics 403 leaves impressions, clicks and saves unreadable', async () => {
    respond(ok({ id: 'p1' }), fail(403))
    const r = await fetchPinterestMetrics(account, 'p1')
    expect(r.unavailableReason).toBe('analytics_403')
    expect([...(r.unavailable ?? [])].sort()).toEqual(
      ['clicks', 'follows', 'impressions', 'linkClicks', 'profileVisits', 'saves'],
    )
  })

  it('Pinterest: impressions, clicks and saves all come from the same 30-day window', async () => {
    respond(
      ok({ id: 'p1', pin_metrics: { save_count: 99 } }),
      ok({ all: { summary_metrics: { IMPRESSION: 7, PIN_CLICK: 2, SAVE: 1, OUTBOUND_CLICK: 0, PROFILE_VISIT: 0, USER_FOLLOW: 0 } } }),
    )
    const r = await fetchPinterestMetrics(account, 'p1')
    expect(r.saves).toBe(1)
    expect(r.impressions).toBe(7)
    expect(r.unavailable).toBeUndefined()
  })
})

describe('Facebook asks only for metrics Meta still serves', () => {
  it('never requests the retired post_impressions_unique', async () => {
    respond(ok({ data: [] }))
    await fetchFacebookMetrics(account, 'page_post')
    const url = String((global.fetch as jest.Mock).mock.calls[0][0])
    expect(url).not.toContain('post_impressions_unique')
    expect(url).toContain('post_total_media_view_unique')
  })
})
