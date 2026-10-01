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
      ] },
    )

    const result = await fetchInstagramMetrics(account, 'media_1')

    expect(result.impressions).toBe(3100)
    expect(result.basis?.impressions).toBe('views')
    expect(result.likes).toBe(13)
    expect(result.reach).toBe(2400)
    expect(result.unavailable).toBeUndefined()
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
})
