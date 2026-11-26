import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { uploadInChunks, gcsRangeSource, CHUNK_BYTES, ResumableUploadError, type RangeSource } from '@/lib/platforms/youtube/resumable-upload'

// The upload speaks HTTP/1.1 through `http1Fetch` (#3461); here it answers
// through whatever each test puts on `global.fetch`. `http1-fetch.test.ts`
// covers the transport itself.
jest.mock('@/lib/platforms/common/http1-fetch', () => ({
  http1Fetch: (url: string, init: RequestInit) => global.fetch(url, init),
}))

/**
 * The publisher used to download the whole video into a Buffer, copy that
 * Buffer into an ArrayBuffer, and PUT the lot in one request — two full copies
 * of the file in the heap of one Cloud Run instance, and a dropped
 * connection at 95% threw all of it away. It asked for `uploadType=resumable`
 * and used none of it.
 *
 * What matters here is not that bytes arrive, but that peak memory is a chunk
 * rather than a file, and that the server's own idea of what it stored wins
 * over our arithmetic.
 */

/** A source that records every range asked of it, so we can assert on them. */
function fakeSource(size: number): RangeSource & { reads: Array<[number, number]> } {
  const reads: Array<[number, number]> = []
  return {
    size,
    reads,
    async readRange(start, end) {
      reads.push([start, end])
      return Buffer.alloc(end - start + 1, 1)
    },
  }
}

const incomplete = (upto: number) =>
  new Response(null, { status: 308, headers: { Range: `bytes=0-${upto}` } })

const finished = (id = 'vid_123') =>
  new Response(JSON.stringify({ id }), { status: 200, headers: { 'content-type': 'application/json' } })

describe('uploadInChunks', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('sends a small file as a single chunk covering every byte', async () => {
    const fetchMock = jest.fn<Promise<Response>, [string, RequestInit]>().mockResolvedValue(finished())
    global.fetch = fetchMock as unknown as typeof fetch

    const source = fakeSource(1000)
    const result = await uploadInChunks('https://upload.example/session', source, 'video/mp4')

    expect(result.id).toBe('vid_123')
    expect(source.reads).toEqual([[0, 999]])
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const headers = fetchMock.mock.calls[0][1].headers as Record<string, string>
    expect(headers['Content-Range']).toBe('bytes 0-999/1000')
    expect(headers['Content-Length']).toBe('1000')
  })

  it('never holds more than one chunk, however large the file', async () => {
    const size = CHUNK_BYTES * 3 + 17
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit]>()
      .mockResolvedValueOnce(incomplete(CHUNK_BYTES - 1))
      .mockResolvedValueOnce(incomplete(CHUNK_BYTES * 2 - 1))
      .mockResolvedValueOnce(incomplete(CHUNK_BYTES * 3 - 1))
      .mockResolvedValueOnce(finished())
    global.fetch = fetchMock as unknown as typeof fetch

    const source = fakeSource(size)
    await uploadInChunks('https://upload.example/session', source, 'video/mp4')

    // Four chunks, and not one of them larger than the cap. This is the whole
    // point: the old code's single read was the entire file.
    expect(source.reads).toHaveLength(4)
    for (const [start, end] of source.reads) {
      expect(end - start + 1).toBeLessThanOrEqual(CHUNK_BYTES)
    }
    // Contiguous, no gaps, and ending exactly on the last byte.
    expect(source.reads[0][0]).toBe(0)
    expect(source.reads[3][1]).toBe(size - 1)
    source.reads.forEach(([start], i) => {
      if (i > 0) expect(start).toBe(source.reads[i - 1][1] + 1)
    })
  })

  it('every chunk but the last is a multiple of 256 KiB, as Google requires', () => {
    expect(CHUNK_BYTES % (256 * 1024)).toBe(0)
  })

  it('resumes from the offset the server reports, not the one we assumed', async () => {
    // The server accepted less than we sent. Trusting our own arithmetic here
    // would leave a hole in the video.
    const size = CHUNK_BYTES * 2
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit]>()
      .mockResolvedValueOnce(incomplete(999))
      .mockResolvedValueOnce(finished())
    global.fetch = fetchMock as unknown as typeof fetch

    const source = fakeSource(size)
    await uploadInChunks('https://upload.example/session', source, 'video/mp4')

    expect(source.reads[1][0]).toBe(1000)
  })

  it('re-asks the session after a dropped connection instead of starting over', async () => {
    const size = CHUNK_BYTES * 2
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit]>()
      // First chunk dies mid-flight.
      .mockRejectedValueOnce(new Error('ECONNRESET'))
      // The status query says half of it landed anyway.
      .mockResolvedValueOnce(incomplete(CHUNK_BYTES - 1))
      .mockResolvedValueOnce(finished())
    global.fetch = fetchMock as unknown as typeof fetch

    const source = fakeSource(size)
    const result = await uploadInChunks('https://upload.example/session', source, 'video/mp4')

    expect(result.id).toBe('vid_123')
    // Resumed at the server's offset rather than re-sending from zero.
    expect(source.reads[1][0]).toBe(CHUNK_BYTES)
  })

  it('treats the upload as done when the lost response was the final one', async () => {
    // The bytes arrived and the 200 did not. Re-sending would be a duplicate
    // upload, so the status query has to be believed.
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit]>()
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce(finished('vid_recovered'))
    global.fetch = fetchMock as unknown as typeof fetch

    const result = await uploadInChunks('https://upload.example/session', fakeSource(500), 'video/mp4')
    expect(result.id).toBe('vid_recovered')
  })

  it('retries an HTTP/2 stream reset on the status query in place, without a second session', async () => {
    // #3461: the reset that followed a dropped chunk hit the status query too,
    // which had no retry and failed an upload that still had attempts left.
    const reset = () =>
      Object.assign(new TypeError('fetch failed'), {
        cause: Object.assign(new Error('Stream closed with error code NGHTTP2_ENHANCE_YOUR_CALM'), {
          code: 'ERR_HTTP2_STREAM_ERROR',
        }),
      })
    const size = CHUNK_BYTES * 2
    const fetchMock = jest
      .fn<Promise<Response>, [string, RequestInit]>()
      .mockRejectedValueOnce(reset()) // chunk 1
      .mockRejectedValueOnce(reset()) // status query
      .mockResolvedValueOnce(incomplete(CHUNK_BYTES - 1)) // status query, again
      .mockResolvedValueOnce(finished('vid_after_reset')) // chunk 2
    global.fetch = fetchMock as unknown as typeof fetch

    const source = fakeSource(size)
    const result = await uploadInChunks('https://upload.example/session', source, 'video/mp4')

    expect(result.id).toBe('vid_after_reset')
    // Every request went to the one session: nothing opened a second upload.
    expect(new Set(fetchMock.mock.calls.map(([url]) => url))).toEqual(new Set(['https://upload.example/session']))
    expect(source.reads[1][0]).toBe(CHUNK_BYTES)
  })

  it('still gives up once resets on the status query spend the attempt budget', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('fetch failed')) as unknown as typeof fetch

    await expect(uploadInChunks('https://upload.example/session', fakeSource(500), 'video/mp4'))
      .rejects.toThrow('fetch failed')
    // One chunk try plus three status queries: four attempts, not unbounded.
    expect(global.fetch).toHaveBeenCalledTimes(4)
  })

  it('uses the transport it is given', async () => {
    const send = jest.fn().mockResolvedValue(finished('vid_sent'))
    const result = await uploadInChunks('https://upload.example/session', fakeSource(10), 'video/mp4', send)
    expect(result.id).toBe('vid_sent')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('gives up on a 4xx and carries the status through for classification', async () => {
    // The publish route classifies on the status code and body, so a refusal
    // must not be flattened into a generic message. A 403 here is how quota
    // exhaustion reaches `googleQuotaKind`.
    const body = JSON.stringify({ error: { errors: [{ reason: 'quotaExceeded' }] } })
    // A fresh Response per call: a body can only be read once.
    global.fetch = jest
      .fn()
      .mockImplementation(async () => new Response(body, { status: 403 })) as unknown as typeof fetch

    const failure = uploadInChunks('https://upload.example/session', fakeSource(500), 'video/mp4')
    await expect(failure).rejects.toThrow(ResumableUploadError)
    await expect(
      uploadInChunks('https://upload.example/session', fakeSource(500), 'video/mp4')
    ).rejects.toThrow(/403[\s\S]*quotaExceeded/)
  })

  it('refuses an empty file rather than opening a zero-byte session', async () => {
    await expect(uploadInChunks('https://upload.example/session', fakeSource(0), 'video/mp4'))
      .rejects.toThrow(/empty/i)
  })
})

describe('gcsRangeSource', () => {
  it('asks storage for the exact range and never for the whole object', async () => {
    const asked: Array<{ start: number; end: number }> = []
    const file = {
      createReadStream(options: { start: number; end: number }) {
        asked.push(options)
        const chunks = [Buffer.from('ab'), Buffer.from('cd')]
        return {
          on(event: string, handler: (arg?: unknown) => void) {
            if (event === 'data') chunks.forEach((c) => handler(c))
            if (event === 'end') handler()
            return this
          },
        } as unknown as NodeJS.ReadableStream
      },
    }

    const source = gcsRangeSource(file, 4)
    const buf = await source.readRange(0, 3)

    expect(asked).toEqual([{ start: 0, end: 3 }])
    expect(buf.toString()).toBe('abcd')
    expect(source.size).toBe(4)
  })
})

/**
 * The regression that matters is not in this module — it is a `file.download()`
 * reappearing in the publisher, which is what put two copies of a video in
 * one instance's memory. Source-text, because reaching the publisher's upload path
 * needs Firestore, GCS and a live OAuth token.
 */
describe('the publisher streams rather than buffers', () => {
  const publisher = readFileSync(
    join(process.cwd(), 'src/lib/platforms/youtube/publisher.ts'),
    'utf8'
  )

  it('hands the upload a range source instead of a downloaded buffer', () => {
    expect(publisher).toContain('uploadInChunks(')
    expect(publisher).toContain('gcsRangeSource(file, videoSize)')
  })

  it('no longer copies the file a second time for fetch', () => {
    // `fileBuffer.buffer.slice(...)` was the second full copy.
    expect(publisher).not.toMatch(/fileBuffer/)
    expect(publisher).not.toMatch(/\.buffer\.slice\(/)
  })

  it('never downloads the video, not even to measure it', () => {
    // The length probe for media uploaded before durations were captured used
    // to download up to 100 MB; it now reads only the moov box
    // (`readStoredVideoTrackInfo`, which also gives the picture's shape).
    expect(publisher).not.toMatch(/file\.download\(/)
    expect(publisher).toContain('readStoredVideoTrackInfo(file, videoSize)')
  })

  it('takes the byte count from object metadata, not from the bytes', () => {
    expect(publisher).toContain("videoSize = Number(metadata.size ?? 0)")
    expect(publisher).toContain("'X-Upload-Content-Length': String(videoSize)")
  })

  it('sends the chunks and status queries over HTTP/1.1 by default (#3461)', () => {
    const upload = readFileSync(join(process.cwd(), 'src/lib/platforms/youtube/resumable-upload.ts'), 'utf8')
    expect(upload).toContain('send: UploadSend = http1Fetch')
    expect(upload).not.toMatch(/(?<![\w.])fetch\(/)
  })

  it('opens the session over HTTP/1.1, never through the HTTP/2 global fetch (#3461)', () => {
    const openSession = publisher.slice(publisher.indexOf('const openSession'), publisher.indexOf('let initiateResponse'))
    expect(openSession).toContain('http1Fetch(')
    expect(openSession).not.toMatch(/(?<![\w.])fetch\(/)
  })

  it('opens the session in one place, so a token refresh cannot fork the logic', () => {
    // The 401 handler used to carry its own copy of the whole upload. Only one
    // PUT of video bytes should exist in this file, and it is in the module
    // under test, not here.
    expect((publisher.match(/uploadInChunks\(/g) ?? []).length).toBe(1)
    expect((publisher.match(/const openSession/g) ?? []).length).toBe(1)
  })
})
