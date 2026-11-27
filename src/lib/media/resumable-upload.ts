import { sendWithProgress } from '@/lib/media/send-with-progress'

/**
 * Send a large file into a Cloud Storage resumable upload session, in chunks,
 * so a dropped connection costs at most the chunk in flight.
 *
 * A large video used to go up as one signed PUT, so a connection that dropped
 * at 90% threw all of it away, and every Retry started again from the first
 * byte: on 2026-11-27 an 841 MB video failed five times at the upload step and
 * never landed (#3498). The session lives on in `storage-service.ts` across a
 * Retry, and this asks where it stopped before sending anything.
 *
 * The bucket says how much it holds in a 308's `Range` header, which Cloud
 * Storage's upload endpoint exposes cross-origin by itself (checked against
 * the dev bucket, 2026-11-27). Where a reply lacks it, `queryOffset` asks our
 * server, which reads the session without CORS in the way, and a resume
 * always starts there.
 *
 * Every media file goes this way, whatever its size (#3517): a file under
 * 8 MiB used to be one PUT with no second try, so a phone that hid the page or
 * switched networks lost every small file in flight, and a paused upload could
 * not pick up where it stopped.
 */

/** Bytes per request. A multiple of 256 KiB, as Cloud Storage requires. */
export const RESUMABLE_CHUNK_BYTES = 8 * 1024 * 1024

/** Dropped connections in a row the uploader carries on through by itself. */
const MAX_AUTO_RESUMES = 3

/** Wait before the first automatic resume; doubles each time. */
const FIRST_BACKOFF_MS = 2_000

/** Where the session stands, as the bucket tells it. */
export type SessionStatus = { complete: true } | { complete: false; offset: number }

/** The session is gone (expired after a week, or cancelled): start a new one. */
export class UploadSessionGoneError extends Error {
  constructor(status: number) {
    super(`Upload session is gone (${status})`)
    this.name = 'UploadSessionGoneError'
  }
}

/**
 * The next byte the bucket wants, from a 308's `Range` (`bytes=0-1048575`).
 * `null` when the header is absent: no bytes held, or a header the browser
 * could not read.
 */
export function offsetFromRange(range: string | null): number | null {
  if (!range) return null
  const match = /^bytes=0-(\d+)$/.exec(range.trim())
  return match ? Number(match[1]) + 1 : null
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** Longest wait for the connection to come back before trying anyway. */
const MAX_OFFLINE_WAIT_MS = 60_000

/**
 * Resolves when the browser is online again, or after `MAX_OFFLINE_WAIT_MS`
 * (an upload with no watchdog must not wait forever); rejects on abort.
 */
function untilOnline(signal: AbortSignal): Promise<void> {
  if (typeof navigator === 'undefined' || navigator.onLine !== false) return Promise.resolve()
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason)
    const done = () => {
      clearTimeout(timer)
      window.removeEventListener('online', done)
      signal.removeEventListener('abort', onAbort)
      resolve()
    }
    const onAbort = () => {
      clearTimeout(timer)
      window.removeEventListener('online', done)
      reject(signal.reason)
    }
    const timer = setTimeout(done, MAX_OFFLINE_WAIT_MS)
    window.addEventListener('online', done, { once: true })
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** The bucket answered 5xx or 429: worth sending again. */
class TransientStatusError extends Error {
  constructor(status: number) {
    super(`Upload failed (${status})`)
    this.name = 'TransientStatusError'
  }
}

/**
 * A failure worth carrying on through: a dropped connection (`TypeError`, as
 * `fetch` and `sendWithProgress` fail) or the bucket's own 5xx/429. Matched by
 * name, not `instanceof`, which does not hold across bundles.
 */
function isTransient(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name
  return name === 'TypeError' || name === 'TransientStatusError'
}

export async function sendResumable(args: {
  sessionUrl: string
  file: Blob
  /** True for a session this file already sent into: ask where it stopped first. */
  resumed: boolean
  signal: AbortSignal
  onProgress?: (loaded: number, total: number) => void
  /** Our server's reading of the session, for when `Range` is not readable here. */
  queryOffset: () => Promise<SessionStatus>
  chunkBytes?: number
  sendImpl?: typeof sendWithProgress
}): Promise<void> {
  const { sessionUrl, file, signal } = args
  const size = file.size
  const chunkBytes = args.chunkBytes ?? RESUMABLE_CHUNK_BYTES
  const send = args.sendImpl ?? sendWithProgress

  let offset = 0
  // A session this file already sent into starts where the bucket says it
  // stopped, never at byte 0.
  let askFirst = args.resumed
  let failures = 0
  while (true) {
    try {
      if (askFirst) {
        const status = await args.queryOffset()
        if (status.complete) {
          args.onProgress?.(size, size)
          return
        }
        offset = status.offset
        askFirst = false
        args.onProgress?.(offset, size)
      }
      const start = offset
      const end = Math.min(start + chunkBytes, size)
      const res = await send(sessionUrl, {
        method: 'PUT',
        headers: { 'Content-Range': `bytes ${start}-${end - 1}/${size}` },
        body: file.slice(start, end),
        signal,
        onProgress: (loaded) => args.onProgress?.(start + Math.min(loaded, end - start), size),
      })
      if (res.status === 200 || res.status === 201) {
        args.onProgress?.(size, size)
        return
      }
      if (res.status === 404 || res.status === 410) throw new UploadSessionGoneError(res.status)
      if (res.status === 429 || res.status >= 500) throw new TransientStatusError(res.status)
      if (res.status !== 308) throw new Error(`Upload failed (${res.status})`)

      const held = offsetFromRange(res.headers.get('Range'))
      if (held !== null) {
        offset = held
      } else {
        const status = await args.queryOffset()
        if (status.complete) {
          args.onProgress?.(size, size)
          return
        }
        offset = status.offset
      }
      // A chunk the bucket took in whole or part is progress; a reply that
      // moves nothing on is a fault, not a reason to send the same bytes forever.
      if (offset <= start) throw new Error(`Upload made no progress at byte ${start}`)
      failures = 0
    } catch (error) {
      // error-reporting: log-only — rethrown unless it is a dropped connection
      // the loop carries on through; the caller reports what it gives up on.
      if (signal.aborted || !isTransient(error) || failures >= MAX_AUTO_RESUMES) throw error
      failures += 1
      // Offline is the commonest cause: wait for the connection, then a beat
      // more, then ask the bucket what it kept. The compose watchdog bounds all
      // of this: a minute without a byte sent gives up, and Retry resumes.
      await untilOnline(signal)
      await sleep(FIRST_BACKOFF_MS * 2 ** (failures - 1), signal)
      askFirst = true
    }
  }
}
