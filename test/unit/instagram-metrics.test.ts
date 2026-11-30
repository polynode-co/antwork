import { fetchInstagramMetrics } from '@/lib/platforms/instagram/metrics'
import type { SocialAccount } from '@/types/database'

jest.mock('@/lib/platforms/instagram/token', () => ({
  refreshInstagramToken: jest.fn(),
  isInstagramTokenExpired: () => false,
}))

/**
 * An Instagram post must not read 0 impressions against real likes.
 *
 * Two independent causes, both fixed here:
 *   - the fetcher asked for `impressions` on Graph v18.0, a metric Meta retired
 *     for media created after 2024-07-02 and removed outright on v22+;
 *   - availability was tracked as one boolean set on HTTP 200, so a 200 with a
 *     partial `data` array wrote `impressions: 0` with an EMPTY `unavailable` —
 *     asserting the post genuinely had zero views. `applyMonotonicGuard` then
 *     pinned it, because 0 is never a decrease from 0.
 *
 * The second is the one that matters: a zero the pipeline believes is worse
 * than a gap it knows about.
 */

const account = {
  accountName: 'example_app',
  accessToken: 'tok',
  loginType: 'instagram_business_login',
} as unknown as SocialAccount

const jsonOk = (body: unknown) => ({ ok: true, json: async () => body })

/** `insights: number` means "the insights call failed with this status". */
function mockFetch(media: unknown, insights: unknown | number) {
  const insightsResponse =
    typeof insights === 'number'
      ? { ok: false, status: insights, text: async () => 'nope' }
      : jsonOk(insights)

  global.fetch = jest.fn()
    .mockResolvedValueOnce(jsonOk(media))
    .mockResolvedValueOnce(insightsResponse) as unknown as typeof fetch
}

describe('fetchInstagramMetrics', () => {
  afterEach(() => jest.resetAllMocks())

  it('maps `views` onto the impressions field and declares the basis', async () => {
    mockFetch(
      { like_count: 13, comments_count: 2, media_type: 'IMAGE' },
      { data: [
        { name: 'views', values: [{ value: 3100 }] },
        { name: 'reach', values: [{ value: 2400 }] },
        { name: 'saved', values: [{ value: 7 }] },
        { name: 'shares', values: [{ value: 1 }] },
        { name: 'follows', values: [{ value: 2 }] },
        { name: 'profile_visits', values: [{ value: 11 }] },
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.impressions).toBe(3100)
    expect(result.basis?.impressions).toBe('views')
    expect(result.likes).toBe(13)
    expect(result.reach).toBe(2400)
    expect(result.unavailable).toBeUndefined()
  })

  it('returns the permalink Instagram reports, so the refresh can heal a dead stored link', async () => {
    mockFetch(
      { like_count: 0, comments_count: 0, media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/DAbCdEf12gh/' },
      { data: [] },
    )
    const result = await fetchInstagramMetrics(account, '18000000000000035')
    expect(result.permalink).toBe('https://www.instagram.com/reel/DAbCdEf12gh/')
    expect(String((global.fetch as jest.Mock).mock.calls[0][0])).toContain('permalink')
  })

  it('never requests the retired `impressions` metric', async () => {
    mockFetch({ like_count: 0, comments_count: 0, media_type: 'IMAGE' }, { data: [] })
    await fetchInstagramMetrics(account, 'media_1')

    const urls = (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0]))
    const insightsUrl = urls.find((u) => u.includes('/insights'))
    expect(insightsUrl).toBeDefined()
    expect(insightsUrl).toContain('metric=views')
    expect(insightsUrl).not.toMatch(/metric=[^&]*\bimpressions\b/)
    // And it must be off the version that removed it.
    expect(insightsUrl).not.toContain('v18.0')
  })

  /** The regression that made every IG post read zero. */
  it('flags a metric missing from a 200 response instead of storing 0', async () => {
    mockFetch(
      { like_count: 13, comments_count: 0, media_type: 'IMAGE' },
      // 200, but `views` simply is not in the array.
      { data: [{ name: 'reach', values: [{ value: 2400 }] }] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.unavailable).toContain('impressions')
    expect(result.reach).toBe(2400)
    // Real engagement still comes through — the media call succeeded.
    expect(result.likes).toBe(13)
  })

  it('treats a per-metric inline error as unavailable, not as zero', async () => {
    mockFetch(
      { like_count: 4, comments_count: 1, media_type: 'REELS' },
      { data: [
        { name: 'views', error: { message: 'metric not supported' } },
        { name: 'reach', values: [{ value: 100 }] },
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')
    expect(result.unavailable).toContain('impressions')
    expect(result.reach).toBe(100)
  })

  it('marks every insight unavailable when the call fails, keeping likes', async () => {
    mockFetch({ like_count: 13, comments_count: 2, media_type: 'IMAGE' }, { ok: false, status: 400 })

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.unavailable).toEqual(
      expect.arrayContaining(['impressions', 'reach', 'saves', 'shares']),
    )
    expect(result.likes).toBe(13)
    expect(result.comments).toBe(2)
  })

  it('names a refused insights call by status, so the run can count it', async () => {
    // A refused call must count as a failure in the run's rate, not vanish.
    mockFetch({ like_count: 13, comments_count: 2, media_type: 'IMAGE' }, 403)

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.unavailableReason).toBe('insights_403')
    expect(result.likes).toBe(13)
  })

  it('reads hidden like counts as unreadable, not as zero likes', async () => {
    mockFetch(
      { comments_count: 2, media_type: 'IMAGE' },
      { data: [
        { name: 'views', values: [{ value: 10 }] },
        { name: 'reach', values: [{ value: 8 }] },
        { name: 'saved', values: [{ value: 0 }] },
        { name: 'shares', values: [{ value: 0 }] },
        { name: 'follows', values: [{ value: 0 }] },
        { name: 'profile_visits', values: [{ value: 0 }] },
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.unavailable).toEqual(['likes'])
  })

  it('asks a story only for the metrics a story has', async () => {
    mockFetch({ like_count: 0, comments_count: 0, media_product_type: 'STORY' }, { data: [] })
    await fetchInstagramMetrics(account, 'story_1')

    const insightsUrl = (global.fetch as jest.Mock).mock.calls
      .map((c) => String(c[0]))
      .find((u) => u.includes('/insights'))!

    expect(insightsUrl).toContain('views')
    // Stories 400 on these, which is why the old code swallowed every failure.
    expect(insightsUrl).not.toContain('saved')
    expect(insightsUrl).not.toContain('shares')
  })

  it('maps follows and profile visits on a feed post, and calls watch time inapplicable', async () => {
    mockFetch(
      { like_count: 4, comments_count: 1, media_product_type: 'FEED', media_type: 'IMAGE' },
      { data: [
        { name: 'views', values: [{ value: 500 }] },
        { name: 'reach', values: [{ value: 400 }] },
        { name: 'saved', values: [{ value: 3 }] },
        { name: 'shares', values: [{ value: 2 }] },
        { name: 'follows', values: [{ value: 5 }] },
        { name: 'profile_visits', values: [{ value: 21 }] },
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')
    const insightsUrl = (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0])).find((u) => u.includes('/insights'))!

    expect(insightsUrl).toContain('follows')
    expect(insightsUrl).toContain('profile_visits')
    expect(insightsUrl).not.toContain('ig_reels_video_view_total_time')
    expect(result.follows).toBe(5)
    expect(result.profileVisits).toBe(21)
    expect(result.inapplicable).toEqual(['watchTimeSeconds'])
    expect(result.unavailable).toBeUndefined()
  })

  it('reads reel watch time in seconds and never asks a reel for follows', async () => {
    mockFetch(
      { like_count: 4, comments_count: 1, media_product_type: 'REELS', media_type: 'VIDEO' },
      { data: [
        { name: 'views', values: [{ value: 200 }] },
        { name: 'reach', values: [{ value: 150 }] },
        { name: 'saved', values: [{ value: 1 }] },
        { name: 'shares', values: [{ value: 0 }] },
        { name: 'ig_reels_video_view_total_time', values: [{ value: 1_234_567 }] },
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'reel_1')
    const insightsUrl = (global.fetch as jest.Mock).mock.calls.map((c) => String(c[0])).find((u) => u.includes('/insights'))!

    expect(insightsUrl).not.toContain('follows')
    expect(insightsUrl).not.toContain('profile_visits')
    expect(result.watchTimeSeconds).toBe(1235)
    expect(result.inapplicable).toEqual(['follows', 'profileVisits'])
  })

  it('withholds the new fields the same way as views while insights are refused', async () => {
    mockFetch({ like_count: 4, comments_count: 1, media_product_type: 'FEED' }, 403)

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.unavailable).toEqual(expect.arrayContaining(['impressions', 'reach', 'follows', 'profileVisits']))
    expect(result.follows).toBeUndefined()
    expect(result.unavailableReason).toBe('insights_403')
  })

  it('does not turn story replies into comments', async () => {
    mockFetch(
      { like_count: 0, comments_count: 0, media_product_type: 'STORY' },
      { data: [{ name: 'replies', values: [{ value: 9 }] }] },
    )

    const result = await fetchInstagramMetrics(account, 'story_1')

    expect(result.comments).toBe(0)
  })
})

/**
 * Instagram answers "Object … does not exist" (code 100, subcode 33) for
 * deleted posts and expired stories, on every tick they are read. A post that
 * is gone is an unreadable read, not a failed run.
 */
describe('fetchInstagramMetrics on media that cannot be read again', () => {
  afterEach(() => jest.resetAllMocks())

  const failMedia = (body: unknown) => {
    global.fetch = jest.fn().mockResolvedValueOnce({
      ok: false,
      status: 400,
      text: async () => JSON.stringify(body),
    }) as unknown as typeof fetch
  }

  it('reads a deleted post as not_found', async () => {
    failMedia({ error: { message: 'Unsupported get request. Object with ID 1 does not exist', type: 'IGApiException', code: 100, error_subcode: 33 } })
    const result = await fetchInstagramMetrics(account, 'media_1')
    expect(result.unavailableReason).toBe('not_found')
    expect(global.fetch).toHaveBeenCalledTimes(1)
  })

  it('reads a dead token as token_expired', async () => {
    failMedia({ error: { message: 'Error validating access token', type: 'OAuthException', code: 190 } })
    expect((await fetchInstagramMetrics(account, 'media_1')).unavailableReason).toBe('token_expired')
  })

  it('still throws on any other 400', async () => {
    failMedia({ error: { message: 'Invalid parameter', code: 100 } })
    await expect(fetchInstagramMetrics(account, 'media_1')).rejects.toThrow('Instagram API error (400)')
  })
})
