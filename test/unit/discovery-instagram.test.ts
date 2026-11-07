/**
 * Instagram creator reads for viral discovery (`discovery/instagram.ts`):
 * Business Discovery on graph.facebook.com through the reader's own IG user
 * id, media paged by cursor back to `since`, hidden like counts left absent,
 * and Meta's refusals sorted into the engine's kinds.
 */
jest.mock('@/lib/platforms/instagram/token', () => ({
  refreshInstagramToken: jest.fn(),
  isInstagramTokenExpired: () => false,
}))

import { discoverInstagram, formatOf, instagramDiscoveryErrorKind } from '@/lib/platforms/discovery/instagram'
import { discoveryErrorKind } from '@/lib/platforms/discovery/types'
import type { SocialAccount } from '@/types/database'

const reader = { id: 'doc1', platform: 'instagram', accountId: '17841', accessToken: 'sys-token', loginType: 'unified_login' } as unknown as SocialAccount
const DAY = 86_400_000
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString()

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fetchMock = jest.fn()
beforeEach(() => {
  fetchMock.mockReset()
  global.fetch = fetchMock as unknown as typeof fetch
})

const discovered = (media: unknown[], after?: string) =>
  json({
    business_discovery: {
      username: 'example_geo',
      name: 'Example Geographic',
      followers_count: 280_000_000,
      media: { data: media, ...(after ? { paging: { cursors: { after } } } : {}) },
    },
    id: '17841',
  })

const read = (extra: Partial<Parameters<typeof discoverInstagram>[1]> = {}, account: SocialAccount = reader) =>
  discoverInstagram(account, { source: 'account', handle: '@Example_Geo', since: new Date(Date.now() - 30 * DAY), pool: 40, ...extra })

describe('the request', () => {
  it('asks Business Discovery on graph.facebook.com through the reader IG user id', async () => {
    fetchMock.mockResolvedValueOnce(discovered([]))
    await read()
    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe('https://graph.facebook.com/v23.0/17841')
    expect(url.searchParams.get('access_token')).toBe('sys-token')
    expect(url.searchParams.get('fields')).toBe(
      'business_discovery.username(example_geo){username,name,followers_count,media.limit(25){id,caption,like_count,comments_count,media_type,media_product_type,permalink,timestamp}}',
    )
  })

  it('refuses a handle Instagram could not hold, and an Instagram Login reader, before any request', async () => {
    await expect(read({ handle: 'not a handle!' })).rejects.toMatchObject({ discoveryKind: 'not_found' })
    const igLogin = { ...reader, loginType: 'instagram_business_login' } as SocialAccount
    await expect(read({}, igLogin)).rejects.toMatchObject({ discoveryKind: 'auth' })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('mapping', () => {
  it('maps caption, permalink, format, counters and the author', async () => {
    fetchMock.mockResolvedValueOnce(
      discovered([
        { id: 'm1', caption: 'A photo', like_count: 10, comments_count: 2, media_type: 'IMAGE', media_product_type: 'FEED', permalink: 'https://www.instagram.com/p/m1/', timestamp: ago(1) },
        { id: 'm2', caption: 'Swipe', like_count: 30, comments_count: 4, media_type: 'CAROUSEL_ALBUM', permalink: 'https://www.instagram.com/p/m2/', timestamp: ago(2) },
        { id: 'm3', caption: 'A reel', like_count: 99, comments_count: 9, media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/m3/', timestamp: ago(3) },
        // Likes hidden by the creator: no `like_count` at all.
        { id: 'm4', comments_count: 5, media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/m4/', timestamp: ago(4) },
      ]),
    )
    const posts = await read()
    expect(posts).toHaveLength(4)
    expect(posts[0]).toEqual({
      id: 'm1',
      text: 'A photo',
      url: 'https://www.instagram.com/p/m1/',
      author: { handle: '@example_geo', name: 'Example Geographic', followers: 280_000_000 },
      publishedAt: expect.any(String),
      format: 'image',
      metrics: { likes: 10, comments: 2 },
    })
    expect(posts.map((p) => p.format)).toEqual(['image', 'carousel', 'video', 'image'])
    expect(posts[3].metrics).toEqual({ comments: 5 })
    expect('likes' in posts[3].metrics).toBe(false)
    expect(posts[3].text).toBe('')
  })

  it('reads every video kind as video', () => {
    expect(formatOf({ media_type: 'VIDEO' })).toBe('video')
    expect(formatOf({ media_type: 'REELS' })).toBe('video')
    expect(formatOf({ media_type: 'VIDEO', media_product_type: 'REELS' })).toBe('video')
    expect(formatOf({ media_type: 'CAROUSEL_ALBUM' })).toBe('carousel')
    expect(formatOf({ media_type: 'IMAGE' })).toBe('image')
  })
})

describe('paging and since_days', () => {
  const page = (from: number, n: number, dayStep = 1) =>
    Array.from({ length: n }, (_, i) => ({ id: `m${from + i}`, caption: 'x', like_count: 1, media_type: 'IMAGE', timestamp: ago((from + i) * dayStep) }))

  it('follows the after cursor until the pool is full', async () => {
    fetchMock.mockResolvedValueOnce(discovered(page(0, 25, 0.1), 'CUR1')).mockResolvedValueOnce(discovered(page(25, 15, 0.1), 'CUR2'))
    const posts = await read()
    expect(posts).toHaveLength(40)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const second = new URL(String(fetchMock.mock.calls[1][0])).searchParams.get('fields')
    expect(second).toContain('media.limit(15).after(CUR1){')
  })

  it('stops at the end of the history', async () => {
    fetchMock.mockResolvedValueOnce(discovered(page(0, 3, 0.1)))
    expect(await read()).toHaveLength(3)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('drops posts older than since_days and stops paging there', async () => {
    // Day 0..24: a page that crosses the 7-day line.
    fetchMock.mockResolvedValueOnce(discovered(page(0, 25), 'CUR1'))
    const posts = await read({ since: new Date(Date.now() - 7 * DAY - 1000) })
    expect(posts.map((p) => p.id)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'])
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

describe("Meta's refusals", () => {
  const refusal = (error: Record<string, unknown>, status = 400) => json({ error: { type: 'OAuthException', ...error } }, status)

  it('an unknown, personal or age-gated handle is not_found', async () => {
    fetchMock.mockResolvedValueOnce(
      refusal({ message: 'Invalid user id', code: 110, error_subcode: 2207013, error_user_title: 'Cannot find User' }),
    )
    const error = await read().catch((e: unknown) => e)
    expect(discoveryErrorKind(error)).toBe('not_found')
  })

  it('an answer without business_discovery is not_found', async () => {
    fetchMock.mockResolvedValueOnce(json({ id: '17841' }))
    await expect(read()).rejects.toMatchObject({ discoveryKind: 'not_found' })
  })

  it('sorts tokens, throttles and the rest', () => {
    expect(instagramDiscoveryErrorKind(400, { code: 190, message: 'Error validating access token' })).toBe('auth')
    for (const code of [4, 17, 32, 613, 80002]) expect(instagramDiscoveryErrorKind(400, { code })).toBe('rate_limited')
    expect(instagramDiscoveryErrorKind(400, { code: 110 })).toBe('not_found')
    expect(instagramDiscoveryErrorKind(400, { code: 100, error_subcode: 2207013 })).toBe('not_found')
    expect(instagramDiscoveryErrorKind(400, { code: 100, message: 'Unsupported get request' })).toBe('rejected')
    expect(instagramDiscoveryErrorKind(500, undefined)).toBe('unavailable')
  })

  it('a 190 from the network reads as auth through the engine brand', async () => {
    fetchMock.mockResolvedValueOnce(refusal({ code: 190, message: 'Session has expired' }, 401))
    const error = await read().catch((e: unknown) => e)
    expect(discoveryErrorKind(error)).toBe('auth')
  })
})
