import { apiResponseError } from '@/lib/client-failure'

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
export function uploadFailureDetail(stage: ComposeUploadStage, error: unknown): Record<string, string> {
  const name = (error as { name?: unknown } | null)?.name
  const code = (error as { code?: unknown } | null)?.code
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return {
    stage,
    ...(typeof name === 'string' ? { errorName: name } : {}),
    ...(typeof code === 'string' ? { errorCode: code } : {}),
    ...(message ? { errorMessage: message.replace(/https?:\/\/\S+/g, '<url>').slice(0, 200) } : {}),
  }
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
}

export async function uploadAndRegisterComposeMedia(args: ComposeUploadArgs): Promise<string> {
  const { file } = args
  const fetchImpl = args.fetchImpl ?? fetch
  // One watchdog for the whole attach — upload AND register — because the user
  // waits on both, and a register that hangs is the same stuck toast.
  const watchdog = uploadWatchdog(
    args.stallTimeoutMs ?? STALL_TIMEOUT_MS,
    args.ceilingMs ?? uploadCeilingMs(file.size)
  )
  try {
    return await uploadThenRegister(args, fetchImpl, watchdog)
  } finally {
    watchdog.stop()
  }
}

async function uploadThenRegister(
  args: ComposeUploadArgs,
  fetchImpl: typeof fetch,
  watchdog: ReturnType<typeof uploadWatchdog>
): Promise<string> {
  const { workspaceId, file, userId, authToken, durationSeconds, upload } = args
  const { signal } = watchdog

  args.onStage?.('upload')
  // Only a count that changes keeps it alive: an engine repeating the same
  // count is not an upload that is moving. A resumable upload's count can step
  // back, to the last byte the bucket confirmed, when it re-sends a chunk a
  // dropped connection cut short (#3498); those bytes are moving too.
  let sent = 0
  const url = await upload(workspaceId, file, signal, (loaded, total) => {
    if (loaded !== sent) {
      sent = loaded
      watchdog.alive()
    }
    args.onProgress?.(loaded, total)
  })

  args.onStage?.('register')
  watchdog.alive()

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
