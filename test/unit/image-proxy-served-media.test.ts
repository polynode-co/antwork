/**
 * #3641: both image proxies answer on the app's own origin, so they answer
 * media only (raster images, video, PDF), never HTML or SVG, and always with
 * a sandboxing CSP. `/api/image/proxy` reads only the prefixes the app shows.
 */
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import {
  isProxyablePath,
  isUntypedContentType,
  servedMediaType,
  sniffRasterImage,
} from '@/lib/media/served-media'

// ---- /api/image/proxy (Storage) ----------------------------------------------

const objects = new Map<string, { contentType?: string; data: Buffer }>()
const fileFor = jest.fn((path: string) => ({
  getMetadata: async () => {
    const o = objects.get(path)
    if (!o) throw Object.assign(new Error('not found'), { code: 404 })
    return [{ size: String(o.data.byteLength), contentType: o.contentType, generation: '1' }]
  },
  download: async () => {
    const o = objects.get(path)
    if (!o) throw Object.assign(new Error('not found'), { code: 404 })
    return [o.data]
  },
  save: jest.fn(async () => {}),
}))

jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => false),
  getAdminStorage: () => ({ bucket: () => ({ file: (path: string) => fileFor(path) }) }),
}))

// ---- /api/image/proxy-external -----------------------------------------------

const upstream = { contentType: null as string | null, body: Buffer.alloc(0) }
jest.mock('@/lib/ssrf-safe-fetch', () => ({
  ssrfSafeFetch: jest.fn(async () => ({
    ok: true,
    status: 200,
    headers: new Headers(upstream.contentType ? { 'content-type': upstream.contentType } : {}),
    body: upstream.body,
  })),
}))

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])
const HTML = Buffer.from('<!doctype html><script>alert(document.domain)</script>')
const SVG = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12"><script>alert(1)</script><rect width="24" height="12" fill="red"/></svg>',
)

function expectSandboxed(res: Response) {
  expect(res.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'")
  expect(res.headers.get('content-disposition')).toBe('inline')
  expect(res.headers.get('x-content-type-options')).toBe('nosniff')
}

const storageUrl = (path: string) =>
  `https://firebasestorage.googleapis.com/v0/b/b/o/${encodeURIComponent(path)}?alt=media`
const storageRequest = (path: string) =>
  new NextRequest(`http://localhost/api/image/proxy?url=${encodeURIComponent(storageUrl(path))}`)
const externalRequest = (url: string) =>
  new NextRequest(`http://localhost/api/image/proxy-external?url=${encodeURIComponent(url)}`)

beforeEach(() => {
  objects.clear()
  fileFor.mockClear()
})

describe('servedMediaType', () => {
  it.each([
    ['image/png', 'image/png'],
    ['Image/JPEG; charset=binary', 'image/jpeg'],
    ['video/mp4', 'video/mp4'],
    ['application/pdf', 'application/pdf'],
  ])('serves %s', (raw, served) => {
    expect(servedMediaType(raw)).toBe(served)
  })

  it.each(['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', 'application/javascript', 'application/octet-stream', '', null])(
    'refuses %s',
    (raw) => {
      expect(servedMediaType(raw)).toBeNull()
    },
  )

  it('knows an untyped answer and recognises raster images by their bytes', () => {
    expect(isUntypedContentType(null)).toBe(true)
    expect(isUntypedContentType('application/octet-stream')).toBe(true)
    expect(isUntypedContentType('text/html')).toBe(false)
    expect(sniffRasterImage(PNG)).toBe('image/png')
    expect(sniffRasterImage(JPEG_HEAD)).toBe('image/jpeg')
    expect(sniffRasterImage(Buffer.from('GIF89a....'))).toBe('image/gif')
    expect(sniffRasterImage(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp')
    expect(sniffRasterImage(HTML)).toBeNull()
    expect(sniffRasterImage(SVG)).toBeNull()
  })
})

describe('isProxyablePath', () => {
  it.each([
    'workspaces/w/media/1-a.png',
    'workspaces/w/logo/1-logo.svg',
    'workspaces/w/media/.thumbnails/1-a.png/1-640.webp',
    'social-profiles/w/facebook-1.jpg',
    'landing/demo.mp4',
    'posts/u/1-old.jpg',
  ])('reads %s', (path) => {
    expect(isProxyablePath(path)).toBe(true)
  })

  it.each([
    'users/u/profile/a.html',
    'temp/processed/x/1.jpg',
    'backups/firestore.json',
    'projects/p/a.png',
    'workspaces/../users/u/profile/a.png',
    'workspaces//a.png',
    'workspacesx/a.png',
    '',
  ])('refuses %s', (path) => {
    expect(isProxyablePath(path)).toBe(false)
  })
})

describe('/api/image/proxy', () => {
  it('serves an image with the sandboxing headers', async () => {
    objects.set('workspaces/w/media/1-a.png', { contentType: 'image/png', data: PNG })
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(storageRequest('workspaces/w/media/1-a.png'))

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expectSandboxed(res)
  })

  it('refuses an object that declares HTML, even under an allowed prefix', async () => {
    objects.set('workspaces/w/media/1-page.png', { contentType: 'text/html', data: HTML })
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(storageRequest('workspaces/w/media/1-page.png'))

    expect(res.status).toBe(415)
    expect(res.headers.get('content-type')).not.toContain('text/html')
  })

  it('refuses an untyped object whose name is not media', async () => {
    objects.set('workspaces/w/media/1-page.html', { data: HTML })
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(storageRequest('workspaces/w/media/1-page.html'))

    expect(res.status).toBe(415)
  })

  it('answers an SVG as a PNG drawing of it, never as SVG', async () => {
    objects.set('workspaces/w/logo/1-logo.svg', { contentType: 'image/svg+xml', data: SVG })
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(storageRequest('workspaces/w/logo/1-logo.svg'))

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expectSandboxed(res)
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata()
    expect(meta.format).toBe('png')
    // Drawn at the raster size, not the SVG's 24 pixels scaled up.
    expect(meta.width).toBe(512)
    expect(meta.height).toBe(256)
  })

  it('does not read outside the prefixes the app shows', async () => {
    objects.set('users/u/profile/a.png', { contentType: 'image/png', data: PNG })
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(storageRequest('users/u/profile/a.png'))

    expect(res.status).toBe(404)
    expect(res.headers.get('location')).toBeNull()
    expect(fileFor).not.toHaveBeenCalled()
  })
})

describe('/api/image/proxy-external', () => {
  it('answers a web page with the transparent pixel, not text/html', async () => {
    upstream.contentType = 'text/html; charset=utf-8'
    upstream.body = HTML
    const { GET } = await import('@/app/api/image/proxy-external/route')
    const res = await GET(externalRequest('https://example.com/'))

    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true)
    expectSandboxed(res)
  })

  it('refuses SVG', async () => {
    upstream.contentType = 'image/svg+xml'
    upstream.body = SVG
    const { GET } = await import('@/app/api/image/proxy-external/route')
    const res = await GET(externalRequest('https://example.com/a.svg'))

    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true)
  })

  it('serves an image under its own type, with the sandboxing headers', async () => {
    upstream.contentType = 'image/jpeg'
    upstream.body = JPEG_HEAD
    const { GET } = await import('@/app/api/image/proxy-external/route')
    const res = await GET(externalRequest('https://example.com/a.jpg'))

    expect(res.headers.get('content-type')).toBe('image/jpeg')
    expect(Buffer.from(await res.arrayBuffer()).equals(JPEG_HEAD)).toBe(true)
    expectSandboxed(res)
  })

  it('serves an untyped image by its bytes, and refuses untyped HTML', async () => {
    const { GET } = await import('@/app/api/image/proxy-external/route')

    upstream.contentType = 'application/octet-stream'
    upstream.body = JPEG_HEAD
    const image = await GET(externalRequest('https://cdn.example.com/a'))
    expect(image.headers.get('content-type')).toBe('image/jpeg')

    upstream.contentType = null
    upstream.body = HTML
    const page = await GET(externalRequest('https://cdn.example.com/b'))
    expect(page.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await page.arrayBuffer()).equals(PNG)).toBe(true)
  })
})
