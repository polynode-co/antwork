/**
 * TikTok `video.list` / `user.info.stats` and YouTube `yt-analytics.readonly`
 * and `youtube.force-ssl`: which accounts are asked for each, and every read
 * path treats a token without them as "requires a scope", never as a failed
 * read or a zero.
 */
import { tiktokConnectScope, tiktokAnalyticsRequestedFor } from '@/lib/socials/tiktok-scopes'
import { YOUTUBE_REPLIES_LIVE, youtubeConnectScope, youtubeRepliesRequestedFor } from '@/lib/socials/youtube-scopes'
import { commentSupportFor } from '@/lib/comments/registry'
import { facebookConnectScopes } from '@/lib/socials/facebook-scopes'
import { fetchTikTokMetrics, requiresScopeResult } from '@/lib/platforms/tiktok/metrics'
import { fetchTikTokFollowers } from '@/lib/platforms/tiktok/followers'
import { readFollowers, staticFollowerReading } from '@/lib/platforms/followers'
import { fetchYouTubeMetrics, withAnalytics } from '@/lib/platforms/youtube/metrics'
import {
  isInsufficientScope,
  mapYouTubeAnalytics,
  youtubeAnalyticsUrl,
} from '@/lib/platforms/youtube/analytics'
import { capabilityFor, capabilityVariantFor } from '@/lib/metrics/capabilities'
import { buildMetricCells } from '@/lib/metrics/build-cells'
import { applyMonotonicGuard } from '@/lib/services/metrics-refresh-service'
import type { PlatformMetrics, SocialAccount } from '@/types/database'

jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: jest.fn(() => ({ collection: jest.fn() })) }))
jest.mock('@/lib/firebase', () => ({}))
const refreshTikTok = jest.fn()
jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: (...a: unknown[]) => refreshTikTok(...a) }))
jest.mock('@/lib/platforms/youtube/token', () => ({
  refreshYouTubeToken: jest.fn(),
  isYouTubeTokenExpired: () => false,
}))
jest.mock('@/lib/platforms/common/token-utils', () => ({ isTokenExpired: () => false }))

const REVIEWER = 'RedactedUid03000000000000000'
const OUTSIDER = 'someExternalUser'

const account = (over: Partial<SocialAccount> = {}) =>
  ({
    id: 'a1',
    workspaceId: 'w1',
    ownerId: REVIEWER,
    platform: 'tiktok',
    accountId: 'open1',
    accountName: 'Acme',
    accountHandle: '@acme',
    accessToken: 't',
    refreshToken: 'r',
    isActive: true,
    ...over,
  }) as unknown as SocialAccount

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
let fetchMock: jest.Mock
beforeEach(() => {
  fetchMock = jest.fn()
  global.fetch = fetchMock as unknown as typeof fetch
  refreshTikTok.mockReset()
})
const respond = (...responses: Response[]) => {
  for (const r of responses) fetchMock.mockResolvedValueOnce(r)
}

describe('scope gating per user', () => {
  it('asks a regular user only for the base TikTok scopes', () => {
    expect(tiktokConnectScope(OUTSIDER)).toBe('user.info.basic,video.publish,video.upload')
    expect(tiktokAnalyticsRequestedFor(OUTSIDER)).toBe(false)
    expect(tiktokAnalyticsRequestedFor(undefined)).toBe(false)
  })

  it('asks the listed accounts for video.list and user.info.stats too', () => {
    const scopes = tiktokConnectScope(REVIEWER).split(',')
    expect(scopes).toEqual(expect.arrayContaining(['video.list', 'user.info.stats', 'video.publish']))
    expect(tiktokAnalyticsRequestedFor('RedactedUid06000000000000000')).toBe(true)
  })

  it('asks everyone for yt-analytics.readonly, which is non-sensitive', () => {
    expect(youtubeConnectScope().split(' ')).toEqual(expect.arrayContaining([
      'https://www.googleapis.com/auth/youtube.upload',
      'https://www.googleapis.com/auth/yt-analytics.readonly',
    ]))
  })

  it('asks only the allowlisted accounts for youtube.force-ssl while replies are off', () => {
    expect(YOUTUBE_REPLIES_LIVE).toBe(false)
    expect(youtubeConnectScope(OUTSIDER)).not.toContain('youtube.force-ssl')
    expect(youtubeConnectScope()).not.toContain('youtube.force-ssl')
    expect(youtubeConnectScope(REVIEWER).split(' ')).toContain('https://www.googleapis.com/auth/youtube.force-ssl')
    expect(youtubeRepliesRequestedFor(REVIEWER)).toBe(true)
    expect(commentSupportFor('youtube', { ownerId: OUTSIDER } as SocialAccount).reply).toMatchObject({ ok: false, reason: 'youtube_reply_scope' })
    expect(commentSupportFor('youtube', { ownerId: REVIEWER } as SocialAccount).reply).toEqual({ ok: true })
  })

  it('facebook asks everyone for read_insights', () => {
    expect(facebookConnectScopes({ businessAccess: false })).toContain('read_insights')
  })
})

describe('TikTok metrics without video.list', () => {
  it('reads scope_not_authorized as requires_scope, without refreshing the token', async () => {
    respond(json({ data: {}, error: { code: 'scope_not_authorized', message: 'x', log_id: 'l' } }, 401))
    const r = await fetchTikTokMetrics(account(), 'v1')
    expect(r.unavailableReason).toBe('requires_scope')
    expect(r.basis).toBeUndefined()
    expect(refreshTikTok).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('still refreshes on access_token_invalid and reads the retry', async () => {
    refreshTikTok.mockResolvedValue('t2')
    respond(
      json({ error: { code: 'access_token_invalid' } }, 401),
      json({ data: { videos: [{ like_count: 3, comment_count: 1, share_count: 2, view_count: 90 }] }, error: { code: 'ok' } }),
    )
    const r = await fetchTikTokMetrics(account(), 'v1')
    expect(r).toMatchObject({ likes: 3, shares: 2, impressions: 90, basis: { impressions: 'views' } })
  })

  it('a requires-scope read is tiktok:basic, so the cells say requires_elevated_scope', () => {
    const read = requiresScopeResult()
    const variant = capabilityVariantFor('tiktok', undefined, read)
    expect(variant).toBe('tiktok:basic')
    const cells = buildMetricCells('tiktok', undefined, variant)
    for (const f of ['likes', 'comments', 'shares', 'impressions'] as const) {
      expect(cells[f]).toMatchObject({ state: 'unsupported', reason: 'requires_elevated_scope', value: null })
    }
  })

  it('keeps an earlier real reading instead of writing zeros', () => {
    const read = requiresScopeResult()
    const { metrics, degradedFields } = applyMonotonicGuard(
      read,
      { likes: 5, comments: 1, shares: 0, impressions: 400 },
      { platform: 'tiktok', variant: capabilityVariantFor('tiktok', undefined, read) },
    )
    expect(metrics).toMatchObject({ likes: 5, impressions: 400 })
    expect(degradedFields).toEqual(expect.arrayContaining(['likes', 'impressions']))
  })

  it('a row with the views basis is tiktok:elevated', () => {
    expect(capabilityVariantFor('tiktok', undefined, { basis: { impressions: 'views' } })).toBe('tiktok:elevated')
    expect(capabilityFor('tiktok', 'likes', 'tiktok:elevated')?.supported).toBe(true)
  })
})

describe('TikTok followers', () => {
  it('maps follower_count', async () => {
    respond(json({ data: { user: { follower_count: 1234 } }, error: { code: 'ok' } }))
    expect(await fetchTikTokFollowers(account())).toEqual({ state: 'measured', followers: 1234 })
    expect(String(fetchMock.mock.calls[0][0])).toContain('fields=follower_count')
  })

  it('a token without user.info.stats is requires_scope, not an error', async () => {
    respond(json({ error: { code: 'scope_not_authorized' } }, 401))
    expect(await fetchTikTokFollowers(account())).toEqual({ state: 'unsupported', reason: 'requires_scope' })
  })

  it('an error in a 200 body is unreadable, never a 0', async () => {
    respond(json({ data: { user: {} }, error: { code: 'internal_error' } }))
    expect(await fetchTikTokFollowers(account())).toEqual({ state: 'unreadable', reason: 'platform_error' })
  })

  it('an owner never asked for the scope costs no request', async () => {
    expect(staticFollowerReading({ platform: 'tiktok', ownerId: OUTSIDER })).toEqual({
      state: 'unsupported',
      reason: 'requires_scope',
    })
    expect(staticFollowerReading({ platform: 'tiktok', ownerId: REVIEWER })).toBeNull()
    expect(await readFollowers(account({ ownerId: OUTSIDER }))).toEqual({ state: 'unsupported', reason: 'requires_scope' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('YouTube Analytics', () => {
  const yt = (over: Partial<SocialAccount> = {}) =>
    account({ platform: 'youtube', accountId: 'UCabc', ...over })
  const dataApi = () => json({ items: [{ statistics: { viewCount: '200', likeCount: '10', commentCount: '2' } }] })

  it('builds the per-video report query', () => {
    const url = new URL(
      youtubeAnalyticsUrl({ accountId: 'UCabc' }, 'vid1', {
        publishedAt: new Date('2026-10-10T12:00:00Z'),
        now: new Date('2026-10-20T00:00:00Z'),
      }),
    )
    expect(url.origin + url.pathname).toBe('https://youtubeanalytics.googleapis.com/v2/reports')
    expect(url.searchParams.get('ids')).toBe('channel==UCabc')
    expect(url.searchParams.get('filters')).toBe('video==vid1')
    expect(url.searchParams.get('metrics')).toBe('estimatedMinutesWatched,shares,subscribersGained')
    expect(url.searchParams.get('startDate')).toBe('2026-10-08')
    expect(url.searchParams.get('endDate')).toBe('2026-10-20')
    expect(youtubeAnalyticsUrl({ accountId: 'legacy' }, 'v')).toContain('channel%3D%3DMINE')
  })

  it('maps minutes to seconds, shares, and subscribers gained to follows', () => {
    const outcome = mapYouTubeAnalytics({
      columnHeaders: [{ name: 'estimatedMinutesWatched' }, { name: 'shares' }, { name: 'subscribersGained' }],
      rows: [[12.5, 4, 3]],
    })
    expect(outcome).toEqual({ kind: 'measured', watchTimeSeconds: 750, shares: 4, follows: 3 })
  })

  it('reads an answered query with no rows as nothing recorded yet', () => {
    expect(mapYouTubeAnalytics({ columnHeaders: [{ name: 'shares' }] })).toEqual({
      kind: 'measured',
      watchTimeSeconds: 0,
      shares: 0,
      follows: 0,
    })
  })

  it('recognises both forms of Google insufficient-scope 403', () => {
    expect(isInsufficientScope({ error: { errors: [{ reason: 'insufficientPermissions' }] } })).toBe(true)
    expect(isInsufficientScope({ error: { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] } })).toBe(true)
    expect(isInsufficientScope({ error: { errors: [{ reason: 'accessNotConfigured' }] } })).toBe(false)
  })

  it('a channel that granted the scope gets the Analytics fields on top of the Data API', async () => {
    respond(
      dataApi(),
      json({
        columnHeaders: [{ name: 'estimatedMinutesWatched' }, { name: 'shares' }, { name: 'subscribersGained' }],
        rows: [[2, 1, 5]],
      }),
    )
    const r = await fetchYouTubeMetrics(yt(), 'vid1')
    expect(r).toMatchObject({ impressions: 200, likes: 10, watchTimeSeconds: 120, shares: 1, follows: 5 })
    expect(capabilityVariantFor('youtube', undefined, r)).toBe('youtube:analytics')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('a channel that has not granted the scope keeps the Data API numbers', async () => {
    respond(dataApi(), json({ error: { code: 403, errors: [{ reason: 'insufficientPermissions' }] } }, 403))
    const r = await fetchYouTubeMetrics(yt(), 'vid1')
    expect(r).toMatchObject({ impressions: 200, likes: 10 })
    expect(r.unavailable).toBeUndefined()
    expect(r.watchTimeSeconds).toBeUndefined()
  })

  it('a failed Analytics read marks its three fields unavailable, keeping earlier values', () => {
    const base = { likes: 1, comments: 0, shares: 0, impressions: 50 }
    const r = withAnalytics(base, { kind: 'unreadable', reason: 'analytics_500' })
    expect(r.unavailable).toEqual(['watchTimeSeconds', 'shares', 'follows'])
    expect(r.unavailableReason).toBe('analytics_500')
    const { metrics } = applyMonotonicGuard(
      r,
      { ...base, shares: 3, watchTimeSeconds: 600, follows: 2 },
      { platform: 'youtube', variant: capabilityVariantFor('youtube', undefined, r) },
    )
    expect(metrics).toMatchObject({ shares: 3, watchTimeSeconds: 600, follows: 2, impressions: 50 })
  })
})

describe('capability variants', () => {
  it('youtube shares, watch time and follows need the Analytics scope', () => {
    for (const f of ['shares', 'watchTimeSeconds', 'follows'] as const) {
      const base = capabilityFor('youtube', f)
      expect(base?.supported === false && base.reason).toBe('requires_elevated_scope')
      expect(capabilityFor('youtube', f, 'youtube:analytics')?.supported).toBe(true)
    }
    expect(capabilityFor('youtube', 'likes', 'youtube:analytics')?.supported).toBe(true)
  })

  it('a stored youtube row with watch time renders measured cells', () => {
    const stored = {
      metrics: { likes: 1, comments: 0, shares: 2, impressions: 10, watchTimeSeconds: 300, follows: 1 },
      fetchedAt: new Date('2026-10-20T00:00:00Z'),
    } as unknown as PlatformMetrics
    const variant = capabilityVariantFor('youtube', undefined, { watchTimeSeconds: 300 })
    const cells = buildMetricCells('youtube', stored, variant)
    expect(cells.shares).toMatchObject({ state: 'measured', value: 2 })
    expect(cells.watchTimeSeconds).toMatchObject({ state: 'measured', value: 300 })
    expect(cells.follows).toMatchObject({ state: 'measured', value: 1 })
    const plain = buildMetricCells('youtube', stored, undefined)
    expect(plain.shares).toMatchObject({ state: 'unsupported', reason: 'requires_elevated_scope' })
  })
})
