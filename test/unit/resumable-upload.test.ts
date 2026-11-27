/**
 * A large upload that loses the connection continues from the last byte the
 * bucket holds, on its own and on Retry (#3498).
 *
 * On 2026-11-27 an 841 MB video went up as one signed PUT and failed five
 * times at the upload step; each Retry started again from the first byte and
 * the file never landed. Large media now goes into a Cloud Storage resumable
 * session, in chunks.
 */
import {
  offsetFromRange,
  sendResumable,
  UploadSessionGoneError,
  type SessionStatus,
} from '@/lib/media/resumable-upload'
import { parseSessionUrl, readSessionStatus } from '@/lib/media/upload-session'

const KB = 1024
const CHUNK = 256 * KB

/** A fake bucket session: holds bytes, answers like Cloud Storage. */
function fakeSession(size: number, opts: { exposeRange?: boolean } = {}) {
  let held = 0
  const sent: Array<{ start: number; end: number }> = []
  // Per call: what to do instead of answering normally.
  const faults: Array<'drop' | 'gone' | 'half-then-drop' | undefined> = []
  const send = jest.fn(async (_url: string, init: {
    headers: Record<string, string>
    body: Blob
    onProgress: (loaded: number, total: number) => void
  }) => {
    const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(init.headers['Content-Range'])!
    const start = Number(match[1])
    const end = Number(match[2]) + 1
    expect(init.body.size).toBe(end - start)
    const fault = faults.shift()
    if (fault === 'gone') return new Response(null, { status: 404 })
    if (fault === 'drop') throw new TypeError('Network request failed')
    if (fault === 'half-then-drop') {
      // The bucket kept the first half of the chunk before the line dropped.
      init.onProgress((end - start) / 2, end - start)
      held = start + (end - start) / 2
      throw new TypeError('Network request failed')
    }
    if (start !== held) return new Response(null, { status: 400 })
    sent.push({ start, end })
    init.onProgress(end - start, end - start)
    held = end
    if (held === size) return new Response('{}', { status: 200 })
    return new Response(null, {
      status: 308,
      headers: opts.exposeRange === false ? {} : { Range: `bytes=0-${held - 1}` },
    })
  })
  const queryOffset = jest.fn(async (): Promise<SessionStatus> =>
    held === size ? { complete: true } : { complete: false, offset: held }
  )
  return {
    send,
    queryOffset,
    sent,
    faults,
    holdAlready: (bytes: number) => { held = bytes },
    get held() { return held },
  }
}

const blob = (size: number) => new Blob([new Uint8Array(size)], { type: 'video/mp4' })
const signal = () => new AbortController().signal

describe('offsetFromRange', () => {
  it('reads the next byte wanted from a Range header', () => {
    expect(offsetFromRange('bytes=0-1048575')).toBe(1048576)
    expect(offsetFromRange(null)).toBeNull()
    expect(offsetFromRange('garbage')).toBeNull()
  })
})

describe('sendResumable', () => {
  it('sends a fresh file chunk by chunk and finishes on the last', async () => {
    const size = CHUNK * 2 + 100
    const session = fakeSession(size)
    const progress: number[] = []
    await sendResumable({
      sessionUrl: 'https://s', file: blob(size), resumed: false, signal: signal(),
      onProgress: (loaded) => progress.push(loaded), queryOffset: session.queryOffset,
      chunkBytes: CHUNK, sendImpl: session.send as never,
    })
    expect(session.sent).toEqual([
      { start: 0, end: CHUNK },
      { start: CHUNK, end: CHUNK * 2 },
      { start: CHUNK * 2, end: size },
    ])
    expect(session.queryOffset).not.toHaveBeenCalled()
    expect(progress[progress.length - 1]).toBe(size)
  })

  it('on Retry sends only the bytes the bucket does not hold yet', async () => {
    const size = CHUNK * 4
    const session = fakeSession(size)
    session.holdAlready(CHUNK * 3)
    await sendResumable({
      sessionUrl: 'https://s', file: blob(size), resumed: true, signal: signal(),
      queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
    })
    expect(session.queryOffset).toHaveBeenCalledTimes(1)
    expect(session.sent).toEqual([{ start: CHUNK * 3, end: size }])
  })

  it('sends nothing for a session that already finished', async () => {
    const size = CHUNK
    const session = fakeSession(size)
    session.holdAlready(size)
    await sendResumable({
      sessionUrl: 'https://s', file: blob(size), resumed: true, signal: signal(),
      queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
    })
    expect(session.send).not.toHaveBeenCalled()
  })

  it('asks our server where it stands when a 308 carries no readable Range', async () => {
    const size = CHUNK * 2
    const session = fakeSession(size, { exposeRange: false })
    await sendResumable({
      sessionUrl: 'https://s', file: blob(size), resumed: false, signal: signal(),
      queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
    })
    expect(session.queryOffset).toHaveBeenCalledTimes(1)
    expect(session.held).toBe(size)
  })

  describe('a dropped connection', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('carries on from the byte the bucket kept, without starting over', async () => {
      const size = CHUNK * 3
      const session = fakeSession(size)
      // The first chunk lands; the second drops with half of it kept, then
      // the line drops once more before anything is sent.
      session.faults.push(undefined, 'half-then-drop', 'drop')
      const done = sendResumable({
        sessionUrl: 'https://s', file: blob(size), resumed: false, signal: signal(),
        queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
      })
      await jest.advanceTimersByTimeAsync(20_000)
      await done
      expect(session.held).toBe(size)
      // Every byte the bucket kept was sent once: no chunk went again from 0.
      expect(session.sent.map((s) => s.start)).toEqual([0, CHUNK * 1.5, CHUNK * 2.5])
      expect(session.queryOffset).toHaveBeenCalledTimes(2)
    })

    it('gives up after a few drops in a row, leaving the session for Retry', async () => {
      const size = CHUNK * 2
      const session = fakeSession(size)
      session.faults.push('drop', 'drop', 'drop', 'drop')
      const done = sendResumable({
        sessionUrl: 'https://s', file: blob(size), resumed: false, signal: signal(),
        queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
      }).catch((e: unknown) => e)
      await jest.advanceTimersByTimeAsync(60_000)
      await expect(done).resolves.toBeInstanceOf(TypeError)
      expect(session.send).toHaveBeenCalledTimes(4)
    })
  })

  it('says a session that is gone is gone', async () => {
    const session = fakeSession(CHUNK)
    session.faults.push('gone')
    await expect(sendResumable({
      sessionUrl: 'https://s', file: blob(CHUNK), resumed: false, signal: signal(),
      queryOffset: session.queryOffset, chunkBytes: CHUNK, sendImpl: session.send as never,
    })).rejects.toBeInstanceOf(UploadSessionGoneError)
  })

  it('stops on a reply that moves nothing on instead of looping', async () => {
    const send = jest.fn(async () => new Response(null, { status: 308 }))
    await expect(sendResumable({
      sessionUrl: 'https://s', file: blob(CHUNK * 2), resumed: false, signal: signal(),
      queryOffset: async () => ({ complete: false, offset: 0 }), chunkBytes: CHUNK, sendImpl: send as never,
    })).rejects.toThrow(/no progress/)
    expect(send).toHaveBeenCalledTimes(1)
  })
})

describe('parseSessionUrl', () => {
  const bucket = 'antwork-test.firebasestorage.app'
  const good = `https://storage.googleapis.com/upload/storage/v1/b/${bucket}/o?uploadType=resumable&name=workspaces%2Fws-1%2Fmedia%2F1-clip.mp4&upload_id=ABC`

  it('accepts a session of this bucket and workspace', () => {
    expect(parseSessionUrl(good, bucket, 'ws-1')).not.toBeNull()
    expect(parseSessionUrl(good.replace(/&name=[^&]+/, ''), bucket, 'ws-1')).not.toBeNull()
  })

  it('refuses anything the server should not send a request to', () => {
    for (const raw of [
      good.replace('storage.googleapis.com', 'evil.example'),
      good.replace('https:', 'http:'),
      good.replace('storage.googleapis.com', 'storage.googleapis.com:8443'),
      good.replace(bucket, 'other-bucket'),
      good.replace('upload_id=ABC', ''),
      good.replace('uploadType=resumable', 'uploadType=media'),
      good.replace('https://', 'https://user:pw@'),
      'not a url',
      42,
    ]) {
      expect(parseSessionUrl(raw, bucket, 'ws-1')).toBeNull()
    }
    expect(parseSessionUrl(good, bucket, 'ws-2')).toBeNull()
  })
})

describe('readSessionStatus', () => {
  const url = new URL('https://storage.googleapis.com/upload/storage/v1/b/b/o?uploadType=resumable&upload_id=A')
  const answering = (status: number, headers: Record<string, string> = {}) =>
    jest.fn(async () => new Response(null, { status, headers })) as unknown as typeof fetch

  it('reads the bytes held, a finished file, and a gone session', async () => {
    const f = answering(308, { Range: 'bytes=0-524287' })
    await expect(readSessionStatus(url, 1_000_000, f)).resolves.toEqual({ complete: false, offset: 524288 })
    expect((f as jest.Mock).mock.calls[0][1]).toMatchObject({
      method: 'PUT',
      headers: { 'Content-Range': 'bytes */1000000' },
    })
    await expect(readSessionStatus(url, 1, answering(308))).resolves.toEqual({ complete: false, offset: 0 })
    await expect(readSessionStatus(url, 1, answering(200))).resolves.toEqual({ complete: true })
    await expect(readSessionStatus(url, 1, answering(410))).resolves.toEqual({ gone: true })
    await expect(readSessionStatus(url, 1, answering(503))).rejects.toThrow(/503/)
  })
})
