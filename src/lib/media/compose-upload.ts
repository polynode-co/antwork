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

export type ComposeMediaType = 'image' | 'video' | 'document' | 'other'

/** The media library's type for a file, matching the workspace media schema. */
export function composeMediaTypeFor(file: { type: string; name: string }): ComposeMediaType {
  if (file.type.startsWith('image/')) return 'image'
  if (file.type.startsWith('video/')) return 'video'
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    return 'document'
  }
  return 'other'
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
}): Promise<string> {
  const { workspaceId, file, userId, authToken, durationSeconds, upload } = args
  const fetchImpl = args.fetchImpl ?? fetch
  // One deadline for the whole attach — upload AND register — because the user
  // waits on both, and a register that hangs is the same stuck toast.
  const signal = AbortSignal.timeout(args.timeoutMs ?? uploadTimeoutMs(file.size))

  const url = await upload(workspaceId, file, signal)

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
    throw await apiResponseError(res, 'Failed to save media to the library')
  }
  return url
}
