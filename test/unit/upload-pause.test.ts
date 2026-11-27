/**
 * An upload pauses while the browser is offline or a phone hides the page,
 * and carries on by itself afterwards, without being reported (#3517).
 *
 * On 2026-11-27 two bursts of twenty and nineteen videos from one phone all
 * failed: the second with `reason: network_hidden`, Safari having hidden the
 * page mid-batch. Every file was reported as `client_flow_failed`.
 */
import { uploadAndRegisterComposeMedia } from '@/lib/media/compose-upload'
import { browserUploadPauseGate } from '@/lib/media/upload-pause'
import { settleInTurns } from '@/lib/media/upload-queue'

// A browser, as far as the gate reads one.
const win = new EventTarget()
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as 'visible' | 'hidden' })
let online = true
beforeAll(() => {
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true })
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true })
  Object.defineProperty(globalThis.navigator, 'onLine', { get: () => online, configurable: true })
})
afterAll(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).window
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (globalThis as any).document
})
beforeEach(() => {
  online = true
  doc.visibilityState = 'visible'
  jest.useFakeTimers()
})
afterEach(() => jest.useRealTimers())

const hide = () => { doc.visibilityState = 'hidden'; doc.dispatchEvent(new Event('visibilitychange')) }
const show = () => { doc.visibilityState = 'visible'; doc.dispatchEvent(new Event('visibilitychange')) }
const goOffline = () => { online = false; win.dispatchEvent(new Event('offline')) }
const goOnline = () => { online = true; win.dispatchEvent(new Event('online')) }

const video = new File([new Uint8Array(16)], 'clip.mp4', { type: 'video/mp4' })
const registered = () => jest.fn(async () => new Response('{}', { status: 201 }))

/**
 * An upload that sends a little, then waits until it is told to finish or its
 * signal aborts; each call is one attempt, as a resumed session would be.
 */
function fakeUpload() {
  const attempts: Array<{ finish: () => void; signal: AbortSignal }> = []
  const upload = jest.fn(
    (_ws: string, _f: File, signal: AbortSignal, onProgress: (loaded: number, total: number) => void) =>
      new Promise<string>((resolve, reject) => {
        onProgress(attempts.length + 1, 16)
        if (signal.aborted) return reject(signal.reason)
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
        attempts.push({ signal, finish: () => resolve('https://cdn.example/clip.mp4') })
      })
  )
  return { upload, attempts }
}

describe('a paused upload', () => {
  it('stops while a phone hides the page, past the stall window, and carries on when it is back', async () => {
    const { upload, attempts } = fakeUpload()
    const fetchImpl = registered()
    let settled = false
    const done = uploadAndRegisterComposeMedia({
      workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl,
      pause: browserUploadPauseGate({ pauseWhenHidden: true }),
    }).finally(() => { settled = true })
    await jest.advanceTimersByTimeAsync(0)
    expect(attempts).toHaveLength(1)

    hide()
    expect(attempts[0].signal.aborted).toBe(true)
    // Five minutes hidden: far past the 60 s stall window, and nothing failed.
    await jest.advanceTimersByTimeAsync(5 * 60_000)
    expect(settled).toBe(false)
    expect(upload).toHaveBeenCalledTimes(1)

    show()
    await jest.advanceTimersByTimeAsync(0)
    expect(upload).toHaveBeenCalledTimes(2)
    attempts[1].finish()
    await expect(done).resolves.toBe('https://cdn.example/clip.mp4')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('stops while offline, and counts a request that dropped as the connection went as the pause', async () => {
    const { attempts } = fakeUpload()
    let calls = 0
    // The first attempt fails as a dropped connection does, a moment before
    // the browser says it is offline.
    const upload = jest.fn(async (...a: Parameters<ReturnType<typeof fakeUpload>['upload']>) => {
      calls += 1
      if (calls === 1) {
        online = false
        throw new TypeError('Network request failed')
      }
      return fakeUploadOnce(a, attempts)
    })
    const done = uploadAndRegisterComposeMedia({
      workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl: registered(),
      pause: browserUploadPauseGate({ pauseWhenHidden: false }),
    })
    await jest.advanceTimersByTimeAsync(10 * 60_000)
    expect(upload).toHaveBeenCalledTimes(1)

    goOnline()
    await jest.advanceTimersByTimeAsync(0)
    expect(upload).toHaveBeenCalledTimes(2)
    attempts[0].finish()
    await expect(done).resolves.toBe('https://cdn.example/clip.mp4')
  })

  it('pauses on going offline mid-upload, and resumes on its own', async () => {
    const { upload, attempts } = fakeUpload()
    const done = uploadAndRegisterComposeMedia({
      workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl: registered(),
      pause: browserUploadPauseGate({ pauseWhenHidden: false }),
    })
    await jest.advanceTimersByTimeAsync(0)
    goOffline()
    expect(attempts[0].signal.aborted).toBe(true)
    await jest.advanceTimersByTimeAsync(3 * 60_000)
    goOnline()
    await jest.advanceTimersByTimeAsync(0)
    attempts[1].finish()
    await expect(done).resolves.toBe('https://cdn.example/clip.mp4')
  })

  it('does not pause for a hidden desktop tab, whose requests keep running', async () => {
    const { upload, attempts } = fakeUpload()
    const done = uploadAndRegisterComposeMedia({
      workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl: registered(),
      pause: browserUploadPauseGate({ pauseWhenHidden: false }),
    })
    await jest.advanceTimersByTimeAsync(0)
    hide()
    expect(attempts[0].signal.aborted).toBe(false)
    attempts[0].finish()
    await expect(done).resolves.toBe('https://cdn.example/clip.mp4')
  })

  it('still fails an upload that stalls while nothing paused it', async () => {
    const { upload } = fakeUpload()
    const done = uploadAndRegisterComposeMedia({
      workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl: registered(),
      pause: browserUploadPauseGate({ pauseWhenHidden: true }),
    })
    const failed = expect(done).rejects.toMatchObject({ name: 'TimeoutError' })
    await jest.advanceTimersByTimeAsync(61_000)
    await failed
  })

  it('still fails a refusal', async () => {
    const upload = jest.fn(async () => { throw new Error('Upload failed (403)') })
    await expect(
      uploadAndRegisterComposeMedia({
        workspaceId: 'ws', file: video, userId: 'u', authToken: 't', upload, fetchImpl: registered(),
        pause: browserUploadPauseGate({ pauseWhenHidden: true }),
      })
    ).rejects.toThrow('Upload failed (403)')
    expect(upload).toHaveBeenCalledTimes(1)
  })
})

describe('a queued batch', () => {
  it('starts no file while the page is hidden, and the rest go up once it is back', async () => {
    const gate = browserUploadPauseGate({ pauseWhenHidden: true })
    hide()
    const started: number[] = []
    const run = settleInTurns(
      [0, 1, 2, 3, 4],
      async (n) => { started.push(n); return n },
      { beforeEach: gate.whenResumed }
    )
    await jest.advanceTimersByTimeAsync(60_000)
    expect(started).toEqual([])
    show()
    const results = await run
    expect(started).toEqual([0, 1, 2, 3, 4])
    expect(results.every((r) => r.status === 'fulfilled')).toBe(true)
  })
})

function fakeUploadOnce(
  [, , signal, onProgress]: Parameters<ReturnType<typeof fakeUpload>['upload']>,
  attempts: Array<{ finish: () => void; signal: AbortSignal }>
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    onProgress(1, 16)
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
    attempts.push({ signal, finish: () => resolve('https://cdn.example/clip.mp4') })
  })
}
