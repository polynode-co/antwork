/**
 * Facebook videos go up in chunks (`upload_phase` start/transfer/finish on
 * graph-video.facebook.com). The single-request upload before it answered 413
 * for 44 MB and 57 MB Reels in prd (2026-11-07..08). Also pinned: the two
 * Facebook errors that read as "unclassified" or "bad content".
 */
import { Readable } from 'node:stream'
import { uploadFacebookVideo } from '@/lib/platforms/facebook/video-upload'
import {
  parsePlatformError,
  wasRecognised,
  isFacebookPageTokenMismatch,
} from '@/lib/platforms/common/error-parser'

const VIDEO = Buffer.alloc(25, 7)

function storedFile(bytes: Buffer) {
  const ranges: Array<[number, number]> = []
  return {
    ranges,
    file: {
      createReadStream: (o: { start?: number; end?: number } = {}) => {
        const start = o.start ?? 0
        const end = o.end ?? bytes.length - 1
        ranges.push([start, end])
        return Readable.from([bytes.subarray(start, end + 1)])
      },
      download: async (o: { start?: number; end?: number } = {}) => [bytes.subarray(o.start ?? 0, (o.end ?? bytes.length - 1) + 1)] as [Buffer],
    },
  }
}

async function bodyText(init: RequestInit | undefined): Promise<string> {
  const body = init?.body
  if (body instanceof URLSearchParams) return body.toString()
  if (body && typeof (body as ReadableStream).getReader === 'function') {
    return Buffer.from(await new Response(body as ReadableStream).arrayBuffer()).toString('latin1')
  }
  return String(body ?? '')
}

function facebook(responses: Array<{ status?: number; json: unknown }>) {
  const calls: Array<{ url: string; body: string; headers: Record<string, string> }> = []
  const fetchImpl = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, body: await bodyText(init), headers: (init?.headers ?? {}) as Record<string, string> })
    const r = responses.shift()
    if (!r) throw new Error('unexpected call')
    return new Response(JSON.stringify(r.json), { status: r.status ?? 200 })
  })
  return { calls, fetchImpl: fetchImpl as unknown as typeof fetch }
}

const base = (fetchImpl: typeof fetch, file: ReturnType<typeof storedFile>['file']) => ({
  pageId: 'PAGE',
  accessToken: 'TOKEN',
  file,
  size: VIDEO.length,
  fileName: 'clip.mp4',
  contentType: 'video/mp4',
  description: 'Watch to the end',
  fetchImpl,
})

describe('uploadFacebookVideo', () => {
  it('starts, sends each chunk Facebook asks for, finishes with the description, returns the video id', async () => {
    const { calls, fetchImpl } = facebook([
      { json: { video_id: 'V1', upload_session_id: 'S1', start_offset: '0', end_offset: '10' } },
      { json: { start_offset: '10', end_offset: '25' } },
      { json: { start_offset: '25', end_offset: '25' } },
      { json: { success: true } },
    ])
    const stored = storedFile(VIDEO)
    await expect(uploadFacebookVideo(base(fetchImpl, stored.file))).resolves.toBe('V1')

    expect(calls.every((c) => c.url === 'https://graph-video.facebook.com/v21.0/PAGE/videos')).toBe(true)
    expect(calls[0].body).toContain('upload_phase=start')
    expect(calls[0].body).toContain('file_size=25')
    expect(calls[1].body).toContain('name="upload_phase"\r\n\r\ntransfer')
    expect(calls[1].body).toContain('name="start_offset"\r\n\r\n0')
    expect(calls[2].body).toContain('name="start_offset"\r\n\r\n10')
    // Facebook's end_offset is exclusive; the storage ranges are inclusive.
    expect(stored.ranges).toEqual([[0, 9], [10, 24]])
    expect(calls[1].headers['Content-Length']).toBe(String(Buffer.byteLength(calls[1].body, 'latin1')))
    expect(calls[3].body).toContain('upload_phase=finish')
    expect(calls[3].body).toContain('published=true')
    expect(calls[3].body).toContain('description=Watch+to+the+end')
  })

  it('throws with the status, which the publish route reads, when a phase is refused', async () => {
    const { fetchImpl } = facebook([
      { json: { video_id: 'V1', upload_session_id: 'S1', start_offset: '0', end_offset: '25' } },
      { status: 413, json: {} },
    ])
    await expect(uploadFacebookVideo(base(fetchImpl, storedFile(VIDEO).file))).rejects.toThrow(
      /^Facebook video upload failed \(413\): transfer/,
    )
  })

  it('refuses a start answer without a session', async () => {
    const { fetchImpl } = facebook([{ json: { video_id: 'V1' } }])
    await expect(uploadFacebookVideo(base(fetchImpl, storedFile(VIDEO).file))).rejects.toThrow(/start/)
  })

  it('refuses a finish Facebook says did not succeed', async () => {
    const { fetchImpl } = facebook([
      { json: { video_id: 'V1', upload_session_id: 'S1', start_offset: '25', end_offset: '25' } },
      { json: { success: false } },
    ])
    await expect(uploadFacebookVideo(base(fetchImpl, storedFile(VIDEO).file))).rejects.toThrow(/finish/)
  })
})

describe('Facebook errors the parser now recognises', () => {
  it('a 413 on a video is too large, not unclassified', () => {
    const parsed = parsePlatformError(
      new Error('Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook video upload failed (413): '),
      'facebook',
    )
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toMatch(/too large/)
  })

  it('a Page token refused for an upload says publish again, then reconnect if it repeats', () => {
    const message =
      'Facebook publish aborted — all 1 attached media file(s) failed to upload: Facebook photo upload failed (400): {"error":{"message":"This Page access token belongs to a Page that has been deleted"}}'
    expect(isFacebookPageTokenMismatch(message)).toBe(true)
    const parsed = parsePlatformError(new Error(message), 'facebook')
    expect(wasRecognised(parsed)).toBe(true)
    expect(parsed.actionableAdvice).toMatch(/Publish again/)
  })
})
