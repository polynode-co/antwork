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
 * deadline is a `TimeoutError` (network tier, a product event), a refusal from
 * our own route is an `ApiResponseError` (the route already filed anything
 * that was its fault).
 */

/** The floor, for small images on a slow connection. */
const MIN_UPLOAD_TIMEOUT_MS = 90_000

/**
 * The throughput below which an upload is treated as stalled: 128 KB/s. Slow
 * mobile uplink still clears it; a request that has stopped moving does not.
 * A 1 GB video — the largest we accept — gets a bit over two hours.
 */
const MIN_BYTES_PER_SECOND = 128 * 1024

export function uploadTimeoutMs(sizeBytes: number): number {
  const byThroughput = Math.ceil((Math.max(0, sizeBytes) / MIN_BYTES_PER_SECOND) * 1000)
  return Math.max(MIN_UPLOAD_TIMEOUT_MS, byThroughput)
}

/**
 * A signal that aborts after `ms` with a `TimeoutError`. Safari before 16 and
 * other older browsers have no `AbortSignal.timeout`: calling it threw
 * "AbortSignal.timeout is not a function" before the upload even started
 * (#3290). The fallback aborts with the same `TimeoutError` reason, so the
 * failure is still classified as a timeout.
 */
function deadlineSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms)
  const controller = new AbortController()
  setTimeout(() => controller.abort(new DOMException('signal timed out', 'TimeoutError')), ms)
  return controller.signal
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

export async function uploadAndRegisterComposeMedia(args: {
  workspaceId: string
  file: File
  userId: string
  authToken: string | undefined
  durationSeconds?: number | null
  /** The storage upload. Takes the signal so the deadline can actually stop it. */
  upload: (workspaceId: string, file: File, signal: AbortSignal) => Promise<string>
  timeoutMs?: number
  fetchImpl?: typeof fetch
  /** Told which step is running, so a failure can say where it stopped. */
  onStage?: (stage: ComposeUploadStage) => void
  /**
   * Removes a stored file the library then refused (the media storage limit,
   * when several files passed the pre-upload check together), so a refused
   * file does not stay in the bucket. Best-effort.
   */
  discard?: (url: string) => Promise<void>
}): Promise<string> {
  const { workspaceId, file, userId, authToken, durationSeconds, upload } = args
  const fetchImpl = args.fetchImpl ?? fetch
  // One deadline for the whole attach — upload AND register — because the user
  // waits on both, and a register that hangs is the same stuck toast.
  const signal = deadlineSignal(args.timeoutMs ?? uploadTimeoutMs(file.size))

  args.onStage?.('upload')
  const url = await upload(workspaceId, file, signal)

  args.onStage?.('register')

  const res = await fetchImpl(`/api/workspace/${workspaceId}/media`, {
    method: 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: JSON.stringify({
      url,
      name: file.name,
      type: composeMediaTypeFor(file),
      size: file.size,
      userId,
      tags: ['compose'],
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
