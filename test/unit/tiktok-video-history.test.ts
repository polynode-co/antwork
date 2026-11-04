/** @jest-environment node */
import type { SocialAccount } from '@/types/database'

const refreshTikTokToken = jest.fn()
jest.mock('@/lib/platforms/tiktok/token', () => ({ refreshTikTokToken: (...a: unknown[]) => refreshTikTokToken(...a) }))

import { fetchHistoricalPosts } from '@/lib/platforms/tiktok/fetcher'
import { getFetcher } from '@/lib/platforms/common/post-fetchers'

const account = (over: Partial<SocialAccount> = {}) =>
  ({
    id: 'acc1',
    workspaceId: 'ws1',
    platform: 'tiktok',
    accountName: 'kitchen',
    accessToken: 'tok',
    refreshToken: 'ref',
    ...over,
  }) as unknown as SocialAccount

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const video = (id: string, createdSec: number, over: Record<string, unknown> = {}) => ({
  id,
  video_description: `caption ${id}`,
  create_time: createdSec,
  share_url: `https://www.tiktok.com/@kitchen/video/${id}`,
  like_count: 5,
  comment_count: 2,
  share_count: 1,
  view_count: 100,
  ...over,
})

let fetchMock: jest.Mock
beforeEach(() => {
  fetchMock = jest.fn()
  global.fetch = fetchMock as unknown as typeof fetch
  refreshTikTokToken.mockReset()
})

describe('TikTok video history', () => {
  it('is registered as the tiktok fetcher', async () => {
    expect((await getFetcher('tiktok'))?.fetchHistoricalPosts).toBe(fetchHistoricalPosts)
  })

  it('maps List Videos into posts and pages with the cursor', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ data: { videos: [video('1', 1_790_000_000)], cursor: 42, has_more: true }, error: { code: 'ok' } }))
      .mockResolvedValueOnce(json({ data: { videos: [video('2', 1_789_000_000)], cursor: 43, has_more: false }, error: { code: 'ok' } }))

    const posts = await fetchHistoricalPosts(account(), { maxPosts: 5 })

    expect(posts.map(p => p.platformPostId)).toEqual(['1', '2'])
    expect(posts[0]).toMatchObject({
      platform: 'tiktok',
      text: 'caption 1',
      mediaType: 'video',
      engagementMetrics: { likes: 5, comments: 2, shares: 1, views: 100 },
      permalink: 'https://www.tiktok.com/@kitchen/video/1',
    })
    expect(posts[0].publishedAt.toISOString()).toBe(new Date(1_790_000_000_000).toISOString())
    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toContain('/v2/video/list/?fields=')
    expect(JSON.parse(init.body)).toEqual({ max_count: 5 })
    expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ max_count: 4, cursor: 42 })
  })

  it('skips videos with no caption and stops at sinceDate', async () => {
    fetchMock.mockResolvedValueOnce(json({
      data: {
        videos: [video('1', 1_790_000_000), video('2', 1_789_500_000, { video_description: '', title: '' }), video('3', 1_700_000_000)],
        cursor: 9,
        has_more: true,
      },
    }))
    const posts = await fetchHistoricalPosts(account(), { maxPosts: 10, sinceDate: new Date(1_780_000_000_000) })
    expect(posts.map(p => p.platformPostId)).toEqual(['1'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('a token without video.list reads as no posts, without refreshing', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: {}, error: { code: 'scope_not_authorized' } }, 401))
    expect(await fetchHistoricalPosts(account())).toEqual([])
    expect(refreshTikTokToken).not.toHaveBeenCalled()
  })

  it('refreshes once on an invalid token and retries', async () => {
    refreshTikTokToken.mockResolvedValueOnce('fresh')
    fetchMock
      .mockResolvedValueOnce(json({ data: {}, error: { code: 'access_token_invalid' } }, 401))
      .mockResolvedValueOnce(json({ data: { videos: [video('1', 1_790_000_000)], has_more: false } }))
    const posts = await fetchHistoricalPosts(account())
    expect(posts).toHaveLength(1)
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer fresh')
  })

  it('an error in a 200 body is no posts, never a crash', async () => {
    fetchMock.mockResolvedValueOnce(json({ data: { videos: [] }, error: { code: 'internal_error' } }))
    expect(await fetchHistoricalPosts(account())).toEqual([])
  })
})
