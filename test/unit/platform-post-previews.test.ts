/**
 * Each network's preview image and video length, taken from the read each
 * fetcher already makes (`PlatformPost.previewImageUrl`, `durationSeconds`),
 * and handed out only as a signed `previewUrl` (`fetchPlatformPosts`'s
 * `previewFields`) or, for an Antwork post, from its library file
 * (`publishedPostPreview`).
 *
 * Which networks give what: YouTube and TikTok a cover and a length;
 * Instagram, Threads, Facebook, Pinterest and Bluesky a preview image;
 * Mastodon a length only (its media is on each instance's own host); X and
 * LinkedIn neither.
 */

import type { SocialAccount } from '@/types/database'

jest.mock('@/lib/utils', () => ({ sleep: jest.fn(async () => undefined) }))
jest.mock('@/lib/platforms/instagram/token', () => ({ isInstagramTokenExpired: () => false, refreshInstagramToken: jest.fn() }))
jest.mock('@/lib/platforms/instagram/graph-host', () => ({ instagramGraphHost: () => 'https://graph.instagram.com' }))
jest.mock('@/lib/platforms/youtube/token', () => ({ isYouTubeTokenExpired: () => false, refreshYouTubeToken: jest.fn() }))
jest.mock('@/lib/media/media-durations', () => ({
  getMediaDurationsByUrl: jest.fn(async (_wid: string, urls: string[]) => new Map(urls.filter((u) => u.includes('clip')).map((u) => [u, 41.6]))),
}))

import { graphMediaPreview } from '@/lib/platforms/common/platform-post-media'
import { fetchHistoricalPosts as instagramPosts } from '@/lib/platforms/instagram/fetcher'
import { fetchHistoricalPosts as facebookPosts } from '@/lib/platforms/facebook/fetcher'
import { fetchHistoricalPosts as youtubePosts, youtubePreview } from '@/lib/platforms/youtube/fetcher'
import { toPlatformPost as tiktokPost } from '@/lib/platforms/tiktok/fetcher'
import { pinPreview } from '@/lib/platforms/pinterest/fetcher'
import { blueskyPreview } from '@/lib/platforms/bluesky/fetcher'
import { mastodonDuration } from '@/lib/platforms/mastodon/fetcher'
import { previewFields } from '@/lib/platforms/common/fetch-platform-posts'
import { publishedPostPreview } from '@/lib/media/post-preview'

const account = { id: 'acc1', workspaceId: 'ws1', accountId: '178', accessToken: 'tok', accountHandle: 'h', accountName: 'n' } as unknown as SocialAccount

let previous: string | undefined
beforeEach(() => {
  previous = process.env.MCP_CONNECT_SECRET
  process.env.MCP_CONNECT_SECRET = 'test-secret'
})
afterEach(() => {
  if (previous === undefined) delete process.env.MCP_CONNECT_SECRET
  else process.env.MCP_CONNECT_SECRET = previous
})

/** The source a signed preview link names. */
const sourceOf = (url: string | undefined) =>
  url ? JSON.parse(Buffer.from(url.split('/previews/')[1].split('.')[0], 'base64url').toString('utf8')).s : undefined

describe('YouTube', () => {
  it('a video carries its medium thumbnail and its length, from the videos.list it already makes', async () => {
    const calls: string[] = []
    global.fetch = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      calls.push(url)
      if (url.includes('/channels')) return new Response(JSON.stringify({ items: [{ contentDetails: { relatedPlaylists: { uploads: 'UU1' } } }] }))
      if (url.includes('/playlistItems')) return new Response(JSON.stringify({ items: [{ snippet: { resourceId: { videoId: 'v1' } } }] }))
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'v1',
              snippet: { title: 'T', description: 'D', publishedAt: '2026-11-01T00:00:00Z', thumbnails: { default: { url: 'https://i.ytimg.com/vi/v1/default.jpg' }, medium: { url: 'https://i.ytimg.com/vi/v1/mqdefault.jpg' } } },
              statistics: {},
              status: { privacyStatus: 'public' },
              contentDetails: { duration: 'PT2M30S' },
            },
          ],
        })
      )
    }) as unknown as typeof fetch
    const [post] = await youtubePosts(account, { maxPosts: 1 })
    expect(post).toMatchObject({ previewImageUrl: 'https://i.ytimg.com/vi/v1/mqdefault.jpg', durationSeconds: 150 })
    expect(calls).toHaveLength(3)
    expect(calls[2]).toContain('part=snippet%2Cstatistics%2Cstatus%2CcontentDetails')
  })

  it('a video without thumbnails or length has neither', () => {
    expect(youtubePreview({})).toEqual({})
  })
})

describe('TikTok', () => {
  it('a video carries its cover and its length from video.list', () => {
    const post = tiktokPost(account, { id: '7', video_description: 'hi', cover_image_url: 'https://p16-sign-va.tiktokcdn.com/c.jpeg', duration: 15 })
    expect(post).toMatchObject({ previewImageUrl: 'https://p16-sign-va.tiktokcdn.com/c.jpeg', durationSeconds: 15 })
    expect(tiktokPost(account, { id: '8', video_description: 'no cover' })).not.toHaveProperty('previewImageUrl')
  })
})

describe('Instagram and Threads', () => {
  it('a video its thumbnail, an image itself, a carousel its first slide', () => {
    expect(graphMediaPreview({ media_type: 'VIDEO', media_url: 'https://x.cdninstagram.com/v.mp4', thumbnail_url: 'https://x.cdninstagram.com/t.jpg' })).toEqual({ previewImageUrl: 'https://x.cdninstagram.com/t.jpg' })
    expect(graphMediaPreview({ media_type: 'IMAGE', media_url: 'https://x.cdninstagram.com/i.jpg' })).toEqual({ previewImageUrl: 'https://x.cdninstagram.com/i.jpg' })
    expect(graphMediaPreview({ media_type: 'VIDEO', media_url: 'https://x.cdninstagram.com/v.mp4' })).toEqual({})
    expect(
      graphMediaPreview({
        media_type: 'CAROUSEL_ALBUM',
        children: { data: [{ media_type: 'VIDEO', media_url: 'https://x/v.mp4', thumbnail_url: 'https://x/t1.jpg' }, { media_type: 'IMAGE', media_url: 'https://x/2.jpg' }] },
      })
    ).toEqual({ previewImageUrl: 'https://x/t1.jpg' })
    expect(graphMediaPreview({ media_type: 'TEXT_POST' })).toEqual({})
  })

  it('Instagram asks for thumbnails in the same read', async () => {
    global.fetch = jest.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: '1', caption: 'reel', timestamp: '2026-11-01T00:00:00Z', media_type: 'VIDEO', media_url: 'https://x/v.mp4', thumbnail_url: 'https://x/t.jpg' }] }))
    ) as unknown as typeof fetch
    const [post] = await instagramPosts(account, { maxPosts: 1 })
    expect(post.previewImageUrl).toBe('https://x/t.jpg')
    expect(post).not.toHaveProperty('durationSeconds')
  })
})

describe('Facebook', () => {
  it("each post's image (a video's too); a text post none", async () => {
    global.fetch = jest.fn(async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: '1', message: 'clip', created_time: '2026-11-01T00:00:00Z', attachments: { data: [{ media: { source: 'https://fb/v.mp4', image: { src: 'https://scontent.fbcdn.net/t.jpg' } } }] } },
            { id: '2', message: 'words', created_time: '2026-11-02T00:00:00Z' },
          ],
        })
      )
    ) as unknown as typeof fetch
    const posts = await facebookPosts(account, { maxPosts: 2 })
    expect(posts.map((p) => p.previewImageUrl)).toEqual(['https://scontent.fbcdn.net/t.jpg', undefined])
  })
})

describe('Pinterest', () => {
  it("a video pin's cover, an image pin's size nearest 400 wide and up, a carousel's first item", () => {
    expect(pinPreview({ cover_image_url: 'https://i.pinimg.com/cover.jpg', video_url: 'https://v.pinimg.com/v.mp4' })).toBe('https://i.pinimg.com/cover.jpg')
    expect(
      pinPreview({ images: { '150x150': { url: 'https://i.pinimg.com/150.jpg', width: 150 }, '600x': { url: 'https://i.pinimg.com/600.jpg', width: 600 }, '1200x': { url: 'https://i.pinimg.com/1200.jpg', width: 1200 } } })
    ).toBe('https://i.pinimg.com/600.jpg')
    expect(pinPreview({ items: [{ images: { '150x150': { url: 'https://i.pinimg.com/first.jpg', width: 150 } } }, { cover_image_url: 'https://i.pinimg.com/2.jpg' }] })).toBe('https://i.pinimg.com/first.jpg')
    expect(pinPreview(undefined)).toBeUndefined()
  })
})

describe('Bluesky', () => {
  it("an image post's thumb, a video's thumbnail, with or without a quote", () => {
    expect(blueskyPreview({ images: [{ thumb: 'https://cdn.bsky.app/t.jpg', fullsize: 'https://cdn.bsky.app/f.jpg' }] })).toBe('https://cdn.bsky.app/t.jpg')
    expect(blueskyPreview({ thumbnail: 'https://video.bsky.app/watch/x/thumbnail.jpg' })).toBe('https://video.bsky.app/watch/x/thumbnail.jpg')
    expect(blueskyPreview({ media: { images: [{ thumb: 'https://cdn.bsky.app/q.jpg' }] } })).toBe('https://cdn.bsky.app/q.jpg')
    expect(blueskyPreview(undefined)).toBeUndefined()
  })
})

describe('Mastodon', () => {
  it("a video's length, never a preview", () => {
    expect(mastodonDuration({ id: '1', media_attachments: [{ type: 'image' }, { type: 'video', meta: { original: { duration: 9.4 } } }] })).toEqual({ durationSeconds: 9 })
    expect(mastodonDuration({ id: '2', media_attachments: [{ type: 'image' }] })).toEqual({})
  })
})

describe('the rows handed out', () => {
  it('sign the network image as a previewUrl and never pass the network URL itself', () => {
    const row = previewFields('ws1', { previewImageUrl: 'https://i.ytimg.com/vi/v1/mqdefault.jpg', durationSeconds: 150 })
    expect(row.durationSeconds).toBe(150)
    expect(row.previewUrl).toMatch(/^https:\/\/api\.antwork\.io\/previews\//)
    expect(sourceOf(row.previewUrl)).toBe('https://i.ytimg.com/vi/v1/mqdefault.jpg')
    expect(JSON.stringify(row)).not.toContain('i.ytimg.com')
  })

  it('carry no preview for an image on a host the agent does not read', () => {
    expect(previewFields('ws1', { previewImageUrl: 'https://files.mastodon.social/a.jpg' })).toEqual({})
    expect(previewFields('ws1', {})).toEqual({})
  })
})

describe('a published Antwork post', () => {
  const lib = (wid: string, file: string) =>
    `https://firebasestorage.googleapis.com/v0/b/bucket/o/${encodeURIComponent(`workspaces/${wid}/media/${file}`)}?alt=media`

  it('its first library file as a preview, and a video its measured length', async () => {
    const out = await publishedPostPreview('ws1', { status: 'published', content: { mediaUrls: [lib('ws1', 'clip.mp4'), lib('ws1', 'b.jpg')] } })
    expect(sourceOf(out.previewUrl)).toBe(lib('ws1', 'clip.mp4'))
    expect(out.durationSeconds).toBe(42)
  })

  it("never another workspace's file", async () => {
    expect(await publishedPostPreview('ws1', { status: 'published', content: { mediaUrls: [lib('ws2', 'a.jpg')] } })).toEqual({})
  })

  it('nothing for a post not published yet, or with no files', async () => {
    expect(await publishedPostPreview('ws1', { status: 'draft', content: { mediaUrls: [lib('ws1', 'a.jpg')] } })).toEqual({})
    expect(await publishedPostPreview('ws1', { status: 'published', content: { text: 'words' } })).toEqual({})
  })
})
