/**
 * Posts read back from a platform carry their files where the read already
 * gives them (`platform-post-media.ts`), so add_media(url=…) can repost one.
 */

import type { SocialAccount } from '@/types/database'
import { mediaUrlsOf } from '@/lib/platforms/common/platform-post-media'

jest.mock('@/lib/utils', () => ({ sleep: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/instagram/token', () => ({ isInstagramTokenExpired: () => false, refreshInstagramToken: jest.fn() }))
jest.mock('@/lib/platforms/instagram/graph-host', () => ({ instagramGraphHost: () => 'https://graph.instagram.com' }))

import { fetchHistoricalPosts as instagramPosts } from '@/lib/platforms/instagram/fetcher'
import { fetchHistoricalPosts as facebookPosts } from '@/lib/platforms/facebook/fetcher'

const account = { id: 'acc1', workspaceId: 'ws1', accountId: '178', accessToken: 'tok', accountHandle: 'h', accountName: 'n' } as unknown as SocialAccount

const answer = (data: unknown[]) => {
  const fetchMock = jest.fn(async () => new Response(JSON.stringify({ data }), { status: 200 }))
  global.fetch = fetchMock as unknown as typeof fetch
  return fetchMock
}

describe('mediaUrlsOf', () => {
  it('keeps https URLs once, in order, at most 10; none is undefined', () => {
    expect(mediaUrlsOf(['https://a/1.jpg', null, 'http://a/2.jpg', 'https://a/1.jpg', 'https://a/3.mp4'])).toEqual(['https://a/1.jpg', 'https://a/3.mp4'])
    expect(mediaUrlsOf(Array.from({ length: 12 }, (_, i) => `https://a/${i}.jpg`))).toHaveLength(10)
    expect(mediaUrlsOf([undefined])).toBeUndefined()
  })
})

describe('fetchers', () => {
  it('Instagram: a reel its video, a carousel every slide, in the same read', async () => {
    const fetchMock = answer([
      { id: '1', caption: 'reel', timestamp: '2026-11-01T00:00:00Z', media_type: 'VIDEO', media_url: 'https://cdn.ig/v.mp4' },
      {
        id: '2',
        caption: 'slides',
        timestamp: '2026-11-02T00:00:00Z',
        media_type: 'CAROUSEL_ALBUM',
        media_url: 'https://cdn.ig/1.jpg',
        children: { data: [{ media_url: 'https://cdn.ig/1.jpg' }, { media_url: 'https://cdn.ig/2.jpg' }] },
      },
    ])
    const posts = await instagramPosts(account, { maxPosts: 2 })
    expect(posts.map((p) => p.mediaUrls)).toEqual([['https://cdn.ig/v.mp4'], ['https://cdn.ig/1.jpg', 'https://cdn.ig/2.jpg']])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(String((fetchMock.mock.calls[0] as unknown[])[0])).toContain('children%7Bmedia_url%2Cthumbnail_url%2Cmedia_type%7D')
  })

  it('Facebook: a video its file, an album each photo, a text post none', async () => {
    answer([
      { id: '1', message: 'clip', created_time: '2026-11-01T00:00:00Z', attachments: { data: [{ media: { source: 'https://fb/v.mp4', image: { src: 'https://fb/thumb.jpg' } } }] } },
      {
        id: '2',
        message: 'album',
        created_time: '2026-11-02T00:00:00Z',
        attachments: { data: [{ subattachments: { data: [{ media: { image: { src: 'https://fb/1.jpg' } } }, { media: { image: { src: 'https://fb/2.jpg' } } }] } }] },
      },
      { id: '3', message: 'words', created_time: '2026-11-03T00:00:00Z' },
    ])
    const posts = await facebookPosts(account, { maxPosts: 3 })
    expect(posts.map((p) => p.mediaUrls)).toEqual([['https://fb/v.mp4'], ['https://fb/1.jpg', 'https://fb/2.jpg'], undefined])
  })
})
