/**
 * Large media is streamed by range, never read whole into memory
 * (a large video read whole can exhaust the instance's memory).
 */
import { Readable } from 'node:stream'
import { NextRequest } from 'next/server'

const SIZE = 50 * 1024 * 1024
const download = jest.fn()
const createReadStream = jest.fn((opts: { start: number; end: number }) =>
  Readable.from([Buffer.alloc(opts.end - opts.start + 1)]),
)
let objectSize = SIZE
const getMetadata = jest.fn(async () => [{ size: String(objectSize), contentType: 'video/mp4' }])
let canSign = false
const getSignedUrl = jest.fn(async () => ['https://storage.googleapis.com/b/signed?X-Goog-Signature=x'])

jest.mock('@/lib/firebase-admin', () => ({
  initializeAdmin: jest.fn(),
  canSignUrls: jest.fn(async () => canSign),
  getAdminStorage: () => ({
    bucket: () => ({ file: () => ({ getMetadata, download, createReadStream, getSignedUrl }) }),
  }),
}))

const storageUrl = (name: string) =>
  `https://firebasestorage.googleapis.com/v0/b/b/o/workspaces%2Fw%2Fmedia%2F${name}?alt=media`

function request(name: string, range?: string) {
  const url = `http://localhost/api/image/proxy?url=${encodeURIComponent(storageUrl(name))}`
  return new NextRequest(url, { headers: range ? { range } : {} })
}

beforeEach(() => {
  download.mockReset()
  createReadStream.mockClear()
  getSignedUrl.mockClear()
  objectSize = SIZE
  canSign = false
})

describe('/api/image/proxy for large files', () => {
  it('answers an open range with a capped 206 and never downloads the whole file', async () => {
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('big.mp4', 'bytes=0-'))

    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe(`bytes 0-${8 * 1024 * 1024 - 1}/${SIZE}`)
    expect((await res.arrayBuffer()).byteLength).toBe(8 * 1024 * 1024)
    expect(download).not.toHaveBeenCalled()
  })

  it('serves the tail of the file when the player seeks there', async () => {
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('big2.mp4', `bytes=${SIZE - 100}-`))

    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe(`bytes ${SIZE - 100}-${SIZE - 1}/${SIZE}`)
    expect((await res.arrayBuffer()).byteLength).toBe(100)
  })

  it('still buffers small files', async () => {
    objectSize = 1000
    download.mockResolvedValue([Buffer.alloc(1000)])
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('small.mp4', 'bytes=0-'))

    expect(res.status).toBe(206)
    expect(download).toHaveBeenCalledTimes(1)
    expect(createReadStream).not.toHaveBeenCalled()
  })

  // #3383: a thumbnail's `bytes=0-` used to get the rest of the clip.
  it('caps an open range on a buffered file at 1 MB', async () => {
    const size = 6 * 1024 * 1024
    objectSize = size
    download.mockResolvedValue([Buffer.alloc(size)])
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('medium.mp4', 'bytes=0-'))

    expect(res.status).toBe(206)
    expect(res.headers.get('content-range')).toBe(`bytes 0-${1024 * 1024 - 1}/${size}`)
    expect((await res.arrayBuffer()).byteLength).toBe(1024 * 1024)

    const tail = await GET(request('medium.mp4', `bytes=${size - 10}-`))
    expect(tail.headers.get('content-range')).toBe(`bytes ${size - 10}-${size - 1}/${size}`)
  })

  it('redirects to a signed Storage URL when it can sign, instead of streaming', async () => {
    canSign = true
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('big3.mp4', 'bytes=0-'))

    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toContain('storage.googleapis.com')
    expect(res.headers.get('cache-control')).toBe('private, max-age=3000')
    expect(createReadStream).not.toHaveBeenCalled()
    expect(download).not.toHaveBeenCalled()
  })

  it('streams when signing fails', async () => {
    canSign = true
    getSignedUrl.mockRejectedValueOnce(new Error('no signBlob'))
    const { GET } = await import('@/app/api/image/proxy/route')
    const res = await GET(request('big4.mp4', 'bytes=0-'))

    expect(res.status).toBe(206)
    expect(createReadStream).toHaveBeenCalled()
  })
})
