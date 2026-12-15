import { apiResponseError, ApiResponseError } from '@/lib/client-failure'
import type { UploadPauseGate } from '@/lib/media/upload-pause'
import { whileUploading } from '@/lib/media/upload-leave-guard'
import { fitImageForUpload } from '@/lib/media/fit-image-upload'

/**
 * Upload a file from Compose and register it in the media library, with a
 * deadline and a checked result.
 *
 * Both halves used to be unguarded. The upload had no timeout, so a stalled
 * request left "Uploading 1 media file(s)..." as the last thing on screen
 * forever; and the register POST's response was never read, so a library write
 * our API refused still attached the file as though nothing had happened. A
 * video uploaded from Compose could get its signed URL and then nothing after
 * it ever landed — no error, no toast, no media doc.
 *
 * A failure here throws something `reportClientFailure` can classify: a
 * stall is a `TimeoutError` (network tier, a product event), a refusal from
 * our own route is an `ApiResponseError` (the route already filed anything
 * that was its fault).
 *
 * The guard is a watchdog on progress, not a deadline. It used to abort at
 * `max(90 s, size / 128 KB/s)` whether or not bytes were still going out, so a
 * 13.7 MB video on a slow uplink died at about 105 s, again on every retry,
 * and then went through the Media page (no deadline) in about five minutes
 * (#3386). Now an upload is given up only when it stops sending.
 */

/**
 * How long an upload may go without sending a byte before it is given up.
 * Also the time the steps around the bytes get: the signed-URL request before
 * them and the library write after.
 */
const STALL_TIMEOUT_MS = 60_000

/** The ceiling's floor, so a small file on a crawling link still finishes. */
const MIN_CEILING_MS = 15 * 60_000

/**
 * The ceiling, for an upload that keeps trickling forever: 32 KB/s, a quarter
 * of the rate the old deadline assumed. A 1 GB video, the largest we accept,
 * gets about nine hours; a 14 MB one the 15-minute floor.
 */
const CEILING_BYTES_PER_SECOND = 32 * 1024

export function uploadCeilingMs(sizeBytes: number): number {
  const byThroughput = Math.ceil((Math.max(0, sizeBytes) / CEILING_BYTES_PER_SECOND) * 1000)
  return Math.max(MIN_CEILING_MS, byThroughput)
}

/**
 * A signal that aborts with a `TimeoutError` when `alive()` has not been
 * called for `stallMs`, or when `ceilingMs` has passed. Plain timers, not
 * `AbortSignal.timeout`, which Safari before 16 does not have (#3290).
 */
function uploadWatchdog(stallMs: number, ceilingMs: number) {
  const controller = new AbortController()
  const expire = (message: string) => () => {
    if (!controller.signal.aborted) controller.abort(new DOMException(message, 'TimeoutError'))
  }
  const onStall = expire(`upload stalled: nothing sent for ${Math.round(stallMs / 1000)}s`)
  let stall = setTimeout(onStall, stallMs)
  const ceiling = setTimeout(expire(`upload still running after ${Math.round(ceilingMs / 1000)}s`), ceilingMs)
  return {
    signal: controller.signal,
    /** Let the request go for a reason that is not a failure (a pause). */
    abort(reason: unknown) {
      if (!controller.signal.aborted) controller.abort(reason)
    },
    alive() {
      clearTimeout(stall)
      if (!controller.signal.aborted) stall = setTimeout(onStall, stallMs)
    },
    stop() {
      clearTimeout(stall)
      clearTimeout(ceiling)
    },
  }
}

export type ComposeMediaType ='image' | 'video' | 'document' | 'other'

/** The media library's type for a file, matching the workspace media schema. */
export function composeMediaTypeFor(file: { type: string; name: string }): ComposeMediaType {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return 'document'
  }
  return 'other'
}

/**
 * Where a compose upload was when it failed: `prepare` (the sign-in token
 * refresh and the video-duration probe), the storage `upload`, or the library
 * `register` write.
 */
export type ComposeUploadStage = 'prepare' | 'upload' | 'register'

/**
 * What a failed upload reports beyond its `reason`: the step and the error,
 * with URLs removed. `reason: network` alone cannot say whether a failed
 * upload died at the token refresh, the signed-URL request
 * or the storage PUT; nothing reached our server, so the logs could not either.
 */
export function uploadFailureDetail(stage: ComposeUploadStage, error: unknown): Record<string, string | number> {
  const name = (error as { name?: unknown } | null)?.name
  const code = (error as { code?: unknown } | null)?.code
  // Our route's status (`ApiResponseError.status`) or the bucket's
  // (`httpStatus` on a failed PUT): a 413 and a 403 are different fixes.
  const status = (error as { status?: unknown } | null)?.status ?? (error as { httpStatus?: unknown } | null)?.httpStatus
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return {
    stage,
    ...(typeof name === 'string' ? { errorName: name } : {}),
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    ...(typeof status === 'number' ? { httpStatus: status } : {}),
    ...(message ? { errorMessage: message.replace(/https?:\/\/\S+/g, '<url>').slice(0, 200) } : {}),
  }
}

/**
 * The size limit a refused file went over (`file_too_large` from
 * `/api/media/upload-url`), or null when the failure was something else.
 */
export function tooLargeLimitBytes(error: unknown): number | null {
  if (!(error instanceof ApiResponseError) || error.code !== 'file_too_large') return null
  const limit = error.body?.limitBytes
  return typeof limit === 'number' && limit > 0 ? limit : 0
}

/** Whether our route refused the file's type (`content_type_not_allowed`). */
export function isTypeRefusal(error: unknown): boolean {
  return error instanceof ApiResponseError && error.code === 'content_type_not_allowed'
}

type ComposeUploadArgs = {
  workspaceId: string
  file: File
  userId: string
  authToken: string | undefined
  /**
   * Read just before the library write, in place of `authToken`. An upload
   * can outlast the hour an ID token lives, so a token taken before the bytes
   * went out can have expired by the time they land.
   */
  getAuthToken?: () => Promise<string | undefined>
  /** The library record's tags. Default `['compose']`. */
  tags?: string[]
  durationSeconds?: number | null
  /**
   * The storage upload. Takes the signal so the watchdog can actually stop
   * it, and must report the bytes it has sent: an upload that reports none is
   * given up after the stall window.
   */
  upload: (
    workspaceId: string,
    file: File,
    signal: AbortSignal,
    onProgress: (loaded: number, total: number) => void
  ) => Promise<string>
  /** No bytes sent for this long gives up. Default 60 s. */
  stallTimeoutMs?: number
  /** Gives up past this however it is going. Default `uploadCeilingMs(size)`. */
  ceilingMs?: number
  fetchImpl?: typeof fetch
  /** Told which step is running, so a failure can say where it stopped. */
  onStage?: (stage: ComposeUploadStage) => void
  /** Bytes sent so far, for the progress the user sees. */
  onProgress?: (loaded: number, total: number) => void
  /**
   * Removes a stored file the library then refused (the media storage limit,
   * when several files passed the pre-upload check together), so a refused
   * file does not stay in the bucket. Best-effort.
   */
  discard?: (url: string) => Promise<void>
  /**
   * Stops the upload for a while without failing it: offline, or a phone
   * hiding the page (`upload-pause.ts`). While paused the watchdog does not
   * count, nothing is reported, and the upload carries on from its resumable
   * session's bytes once the gate opens (#3517).
   */
  pause?: UploadPauseGate
  /**
   * Makes a photo over the image cap into a smaller copy before it goes up
   * (`fit-image-upload.ts`). Default `fitImageForUpload`.
   */
  fitImage?: (file: File) => Promise<File>
}

export function uploadAndRegisterComposeMedia(args: ComposeUploadArgs): Promise<string> {
  // Leaving the page before the library write lands loses the file, so the
  // browser asks first until both halves settle (#3745).
  return whileUploading(() => uploadAndRegister(args))
}

async function uploadAndRegister(requested: ComposeUploadArgs): Promise<string> {
  // A camera photo over the image cap goes up as a smaller copy rather than
  // being refused (the copy is what is stored and registered).
  const file = await (requested.fitImage ?? fitImageForUpload)(requested.file)
  const args = file === requested.file ? requested : { ...requested, file }
  const fetchImpl = args.fetchImpl ?? fetch
  const url = await uploadUnlessPaused(args)
  // The library write waits for the gate too: a request a hidden page drops
  // would fail a file whose bytes are already stored.
  await args.pause?.whenResumed()
  // A fresh watchdog for the write, which gets the same stall window.
  const watchdog = startWatchdog(args)
  try {
    return await register(args, fetchImpl, watchdog.signal, url)
  } finally {
    watchdog.stop()
  }
}

function startWatchdog(args: ComposeUploadArgs) {
  return uploadWatchdog(args.stallTimeoutMs ?? STALL_TIMEOUT_MS, args.ceilingMs ?? uploadCeilingMs(args.file.size))
}

/** Why a paused upload's request was let go; never reported. */
const PAUSED = 'upload paused: offline or page hidden'

/**
 * The storage upload, waiting out every pause. Each attempt gets its own
 * watchdog, so the time spent paused never counts as a stall, and each one
 * after the first resumes the file's session where the bucket says it stopped.
 */
async function uploadUnlessPaused(args: ComposeUploadArgs): Promise<string> {
  const gate = args.pause
  while (true) {
    await gate?.whenResumed()
    const watchdog = startWatchdog(args)
    let paused = false
    const stopListening = gate?.onPause(() => {
      paused = true
      watchdog.abort(new DOMException(PAUSED, 'AbortError'))
    })
    try {
      return await uploadOnce(args, watchdog)
    } catch (error) {
      // error-reporting: log-only — a pause waits and carries on; anything
      // else is rethrown for the caller to report.
      // A request that failed as the page hid or the connection went is the
      // pause too: the event can land a moment after the error.
      if (gate && (paused || gate.isPaused())) continue
      throw error
    } finally {
      stopListening?.()
      watchdog.stop()
    }
  }
}

async function uploadOnce(args: ComposeUploadArgs, watchdog: ReturnType<typeof uploadWatchdog>): Promise<string> {
  args.onStage?.('upload')
  // Only a count that changes keeps it alive: an engine repeating the same
  // count is not an upload that is moving. A resumable upload's count can step
  // back, to the last byte the bucket confirmed, when it re-sends a chunk a
  // dropped connection cut short (#3498); those bytes are moving too.
  let sent = 0
  return args.upload(args.workspaceId, args.file, watchdog.signal, (loaded, total) => {
    if (loaded !== sent) {
      sent = loaded
      watchdog.alive()
    }
    args.onProgress?.(loaded, total)
  })
}

async function register(
  args: ComposeUploadArgs,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
  url: string
): Promise<string> {
  const { workspaceId, file, userId, authToken, durationSeconds } = args
  args.onStage?.('register')

  const token = args.getAuthToken ? await args.getAuthToken() : authToken
  const res = await fetchImpl(`/api/workspace/${workspaceId}/media`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      url,
      name: file.name,
      type: composeMediaTypeFor(file),
      size: file.size,
      userId,
      tags: args.tags ?? ['compose'],
      ...(durationSeconds !== undefined ? { durationSeconds } : {}),
    }),
  })
  if (!res.ok) {
    const refusal = await apiResponseError(res, 'Failed to save media to the library')
    if (refusal.code === 'storage_limit_reached' && args.discard) {
      await args.discard(url).catch(() => {
        // error-reporting: log-only — an orphaned object costs storage, not
        // the user; the refusal below is what they need to see.
      })
    }
    throw refusal
  }
  return url
}
