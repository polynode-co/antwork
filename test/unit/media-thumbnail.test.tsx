/**
 * #3403: grid cards drew every image from its full-size original, so a page of
 * 40 phone screenshots downloaded 111 MB. Cards now ask the media proxy for a
 * small WebP (`?w=`), and the preview keeps the original.
 */
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { NextRequest } from 'next/server'
import { MediaThumbnail, StoredImage } from '@/components/media/media-card'
import { mediaDisplayUrl } from '@/lib/media/media-display'
import {
  isUnscaledThumbnail,
  parseThumbnailWidth,
  snapThumbnailWidth,
  thumbnailSize,
  thumbnailUrl,
  thumbnailWidthOf,
} from '@/lib/media/thumbnail'

/** Called with the object's path first, then the SDK's arguments. */
const download = jest.fn()
const save = jest.fn()
let metadata: { size: string; contentType: string; generation?: string } = { size: '0', contentType: 'image/png' }
const getMetadata = jest.fn(async () => [metadata])

jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => false),
  getAdminStorage: () => ({
    bucket: () => ({
      file: (path: string) => ({
        getMetadata,
        download: (...args: unknown[]) => download(path, ...args),
        save: (...args: unknown[]) => save(path, ...args),
      }),
    }),
  }),
}))

const notFound = () => Object.assign(new Error('No such object'), { code: 404 })

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2F${name}?alt=media&token=t`

const proxyRequest = (name: string, w?: number) =>
  new NextRequest(
    `http://localhost/api/image/proxy?url=${encodeURIComponent(storageUrl(name))}${w ? `&w=${w}` : ''}`,
  )

async function png(width: number, height: number): Promise<Buffer> {
  const raw = Buffer.alloc(width * height * 3)
  for (let i = 0; i < raw.length; i++) raw[i] = (i * 7919) % 251
  return sharp(raw, { raw: { width, height, channels: 3 } }).png().toBuffer()
}

beforeEach(() => {
  download.mockReset()
  save.mockReset()
  getMetadata.mockClear()
})

describe('thumbnail sizing', () => {
  it('snaps any width up to one the proxy makes', () => {
    expect(snapThumbnailWidth(22)).toBe(128)
    expect(snapThumbnailWidth(384)).toBe(384)
    expect(snapThumbnailWidth(640)).toBe(640)
    expect(snapThumbnailWidth(3840)).toBe(640)
    expect(parseThumbnailWidth('1080')).toBe(640)
    expect(parseThumbnailWidth('nope')).toBeNull()
    expect(parseThumbnailWidth('-1')).toBeNull()
    expect(parseThumbnailWidth(null)).toBeNull()
  })

  it('puts the short edge at the width, caps the long edge, never enlarges', () => {
    expect(thumbnailSize(1080, 1920, 640)).toEqual({ width: 640, height: 1138 })
    expect(thumbnailSize(8000, 1000, 640)).toEqual({ width: 2560, height: 320 })
    expect(thumbnailSize(300, 200, 640)).toEqual({ width: 300, height: 200 })
  })

  it('tells an untouched image from a downscaled one', () => {
    expect(isUnscaledThumbnail(300, 200, 640)).toBe(true)
    expect(isUnscaledThumbnail(640, 1138, 640)).toBe(false)
    expect(isUnscaledThumbnail(2560, 320, 640)).toBe(false)
  })

  it('builds thumbnail URLs only for the media proxy', () => {
    const proxied = `/api/image/proxy?url=${encodeURIComponent(storageUrl('a.png'))}`
    expect(thumbnailUrl(proxied, 750)).toBe(`${proxied}&w=640`)
    expect(thumbnailWidthOf(`${proxied}&w=640`)).toBe(640)
    expect(thumbnailWidthOf(proxied)).toBeNull()
    expect(thumbnailUrl('https://example.com/a.png', 640)).toBeNull()
    expect(thumbnailUrl('/api/image/proxy-external?url=x', 640)).toBeNull()
    expect(thumbnailUrl('', 640)).toBeNull()
  })
})

describe('MediaThumbnail for an image', () => {
  const file = {
    id: 'm1',
    name: 'shot.png',
    url: storageUrl('shot.png'),
    type: 'image' as const,
    size: 3_000_000,
    usedInPosts: 0,
    uploadedAt: new Date(),
  }

  const noop = () => {}

  it('asks for nothing until the card is near the viewport (#3419)', () => {
    const html = renderToStaticMarkup(<MediaThumbnail file={file} kind="image" sizes="200px" />)
    expect(html).not.toContain('<img')
    expect(html).not.toContain('/api/image/proxy')
  })

  it('draws a stored image from proxy thumbnails, never the original', () => {
    const html = renderToStaticMarkup(
      <StoredImage src={mediaDisplayUrl(file.url)} alt={file.name} sizes="(max-width: 640px) 33vw, 200px" onError={noop} />,
    )
    const srcset = /srcSet="([^"]+)"/i.exec(html)?.[1] ?? ''
    const sources = [/ src="([^"]+)"/.exec(html)?.[1] ?? '', ...srcset.split(',').map((s) => s.trim().split(' ')[0])]
    expect(sources.length).toBeGreaterThan(1)
    for (const source of sources) {
      expect(source.replace(/&amp;/g, '&')).toMatch(/^\/api\/image\/proxy\?url=.+&w=(128|384|640)$/)
    }
    expect(html).not.toContain('/_next/image')
  })

  it('draws an external image as it is', () => {
    const html = renderToStaticMarkup(
      <StoredImage src={mediaDisplayUrl('https://example.com/a.png')} alt="a" sizes="200px" onError={noop} />,
    )
    expect(html).toContain('src="https://example.com/a.png"')
    expect(html).not.toContain('w=')
  })
})

describe('/api/image/proxy?w=', () => {
  it('answers a large PNG with a small WebP, and the original without w', async () => {
    const original = await png(1600, 2400)
    metadata = { size: String(original.byteLength), contentType: 'image/png' }
    download.mockResolvedValue([original])
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('big.png', 640))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(res.headers.get('cache-control')).toContain('max-age=604800')
    const body = Buffer.from(await res.arrayBuffer())
    const meta = await sharp(body).metadata()
    expect(meta.width).toBe(640)
    expect(meta.height).toBe(960)

    const full = await GET(proxyRequest('big.png'))
    expect(full.headers.get('content-type')).toBe('image/png')
    expect((await full.arrayBuffer()).byteLength).toBe(original.byteLength)
  })

  it('serves a repeat from memory without touching Storage', async () => {
    const original = await png(800, 800)
    metadata = { size: String(original.byteLength), contentType: 'image/png' }
    download.mockResolvedValue([original])
    const { GET } = await import('@/app/api/image/proxy/route')

    await GET(proxyRequest('again.png', 384))
    download.mockClear()
    getMetadata.mockClear()
    const res = await GET(proxyRequest('again.png', 384))
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(download).not.toHaveBeenCalled()
    expect(getMetadata).not.toHaveBeenCalled()
  })

  it('serves the original when the bytes are not an image sharp can read', async () => {
    const junk = Buffer.from('not an image at all')
    metadata = { size: String(junk.byteLength), contentType: 'image/png' }
    download.mockResolvedValue([junk])
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('junk.png', 640))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect((await res.arrayBuffer()).byteLength).toBe(junk.byteLength)
    warn.mockRestore()
  })

  it('leaves a video alone', async () => {
    metadata = { size: '1000', contentType: 'video/mp4' }
    download.mockResolvedValue([Buffer.alloc(1000)])
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('clip.mp4', 640))
    expect(res.headers.get('content-type')).toBe('video/mp4')
  })
})

describe('/api/image/proxy?w= keeps each thumbnail in Storage (#3419)', () => {
  const kept = (name: string, w: number) => `workspaces/w/media/.thumbnails/${name}/7-${w}.webp`

  it('makes the first one from the original and keeps it beside it', async () => {
    const original = await png(1200, 1800)
    metadata = { size: String(original.byteLength), contentType: 'image/png', generation: '7' }
    download.mockImplementation(async (path: string) => {
      if (path.includes('/.thumbnails/')) throw notFound()
      return [original]
    })
    save.mockResolvedValue(undefined)
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('first.png', 640))
    expect(res.headers.get('content-type')).toBe('image/webp')
    const body = Buffer.from(await res.arrayBuffer())
    expect(download).toHaveBeenCalledWith(kept('first.png', 640))
    expect(download).toHaveBeenCalledWith('workspaces/w/media/first.png')
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][0]).toBe(kept('first.png', 640))
    expect(Buffer.compare(save.mock.calls[0][1], body)).toBe(0)
    expect(save.mock.calls[0][2]).toMatchObject({ contentType: 'image/webp', resumable: false })
  })

  it('serves a kept copy without downloading or resizing the original', async () => {
    const thumbnail = await sharp(await png(640, 960)).webp().toBuffer()
    metadata = { size: '3000000', contentType: 'image/png', generation: '7' }
    download.mockImplementation(async (path: string) => {
      if (path === kept('stored.png', 640)) return [thumbnail]
      throw new Error(`unexpected download of ${path}`)
    })
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('stored.png', 640))
    expect(res.headers.get('content-type')).toBe('image/webp')
    expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), thumbnail)).toBe(0)
    expect(download).toHaveBeenCalledTimes(1)
    expect(save).not.toHaveBeenCalled()
  })

  it('still answers when the copy cannot be kept', async () => {
    const original = await png(800, 800)
    metadata = { size: String(original.byteLength), contentType: 'image/png', generation: '7' }
    download.mockImplementation(async (path: string) => {
      if (path.includes('/.thumbnails/')) throw notFound()
      return [original]
    })
    save.mockRejectedValue(new Error('quota'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('unkept.png', 384))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/webp')
    warn.mockRestore()
  })

  it('makes many at once, every one answered', async () => {
    const original = await png(900, 1600)
    metadata = { size: String(original.byteLength), contentType: 'image/png', generation: '7' }
    download.mockImplementation(async (path: string) => {
      if (path.includes('/.thumbnails/')) throw notFound()
      return [original]
    })
    save.mockResolvedValue(undefined)
    const { GET } = await import('@/app/api/image/proxy/route')

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, i) => GET(proxyRequest(`burst-${i}.png`, 128))),
    )
    for (const res of responses) expect(res.headers.get('content-type')).toBe('image/webp')
    expect(save).toHaveBeenCalledTimes(12)
  })

  it('does not thumbnail a kept thumbnail', async () => {
    const thumbnail = await sharp(await png(640, 640)).webp().toBuffer()
    metadata = { size: String(thumbnail.byteLength), contentType: 'image/webp', generation: '7' }
    download.mockResolvedValue([thumbnail])
    const { GET } = await import('@/app/api/image/proxy/route')

    const res = await GET(proxyRequest('.thumbnails%2Fa.png%2F7-640.webp', 128))
    expect(res.status).toBe(200)
    expect(Buffer.compare(Buffer.from(await res.arrayBuffer()), thumbnail)).toBe(0)
    expect(save).not.toHaveBeenCalled()
  })
})
