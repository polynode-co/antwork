import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setYouTubeThumbnail, THUMBNAIL_MAX_BYTES } from '@/lib/platforms/youtube/thumbnail'
import { platformSettingFields } from '@/lib/posts/draft-input'

/**
 * Custom covers: YouTube's thumbnail (`thumbnails.set` after the upload) and
 * an Instagram Reel's `cover_url`. Users' agents asked for one in October
 * 2026 ("host the documentary's thumbnail so it can be set on the video").
 */

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
const image = (body: Buffer, contentType = 'image/jpeg', status = 200) =>
  jest.fn(async () => ({ ok: status < 400, status, headers: new Headers({ 'content-type': contentType }), body, finalUrl: 'x' }))

describe('setYouTubeThumbnail', () => {
  it('uploads the image to thumbnails.set for the video', async () => {
    const fetchImpl = jest.fn(async () => new Response('{}', { status: 200 }))
    const out = await setYouTubeThumbnail({ videoId: 'v1', accessToken: 'tok', imageUrl: 'https://x/t.jpg', fetchImpl: fetchImpl as never, fetchImage: image(JPEG) as never })
    expect(out).toEqual({ ok: true })
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=v1&uploadType=media')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok', 'Content-Type': 'image/jpeg' })
  })

  it('sniffs the type when the host does not say, and refuses what is not JPEG or PNG', async () => {
    const fetchImpl = jest.fn(async () => new Response('{}', { status: 200 }))
    expect(await setYouTubeThumbnail({ videoId: 'v', accessToken: 't', imageUrl: 'https://x', fetchImpl: fetchImpl as never, fetchImage: image(JPEG, 'application/octet-stream') as never })).toEqual({ ok: true })
    const gif = await setYouTubeThumbnail({ videoId: 'v', accessToken: 't', imageUrl: 'https://x', fetchImpl: fetchImpl as never, fetchImage: image(Buffer.from('GIF89a'), 'image/gif') as never })
    expect(gif).toEqual({ ok: false, reason: 'the thumbnail must be a JPEG or PNG image' })
  })

  it("never throws, and says why: too big, an unverified channel, a dead link", async () => {
    const big = await setYouTubeThumbnail({ videoId: 'v', accessToken: 't', imageUrl: 'https://x', fetchImage: image(Buffer.alloc(THUMBNAIL_MAX_BYTES + 1)) as never })
    expect(big.ok).toBe(false)
    const refused = await setYouTubeThumbnail({
      videoId: 'v', accessToken: 't', imageUrl: 'https://x',
      fetchImpl: (async () => new Response('forbidden', { status: 403 })) as never,
      fetchImage: image(JPEG) as never,
    })
    expect(refused).toMatchObject({ ok: false, reason: expect.stringContaining('verified phone number') })
    const dead = await setYouTubeThumbnail({ videoId: 'v', accessToken: 't', imageUrl: 'https://x', fetchImage: image(JPEG, 'image/jpeg', 404) as never })
    expect(dead).toEqual({ ok: false, reason: 'the image link answered HTTP 404' })
    const thrown = await setYouTubeThumbnail({ videoId: 'v', accessToken: 't', imageUrl: 'https://x', fetchImage: (async () => { throw new Error('blocked host') }) as never })
    expect(thrown).toEqual({ ok: false, reason: 'blocked host' })
  })
})

describe('the settings table', () => {
  it('offers thumbnailUrl on YouTube and coverUrl on Instagram as links, for MCP, the API and the composer', () => {
    expect(platformSettingFields('youtube').find((f) => f.key === 'thumbnailUrl')).toMatchObject({ type: 'url' })
    expect(platformSettingFields('instagram').find((f) => f.key === 'coverUrl')).toMatchObject({ type: 'url' })
  })
})

describe('the publishers', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')

  it('sends a Reel cover only on a Reel', () => {
    const ig = read('src/lib/platforms/instagram/publisher.ts')
    const reel = ig.indexOf("containerPayload.media_type = 'REELS';\n      containerPayload.video_url = mediaItem.url;\n      if (coverUrl) containerPayload.cover_url = coverUrl;")
    expect(reel).toBeGreaterThan(-1)
    expect(ig.match(/containerPayload\.cover_url/g)).toHaveLength(1)
  })

  it('sets the YouTube thumbnail after the upload, without failing the post', () => {
    const yt = read('src/lib/platforms/youtube/publisher.ts')
    expect(yt.indexOf('setYouTubeThumbnail({')).toBeGreaterThan(yt.indexOf('const videoId ='))
    expect(yt).toContain("console.warn(`[youtube] custom thumbnail not set: ${thumb.reason}`")
  })
})
