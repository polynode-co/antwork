import { offsetFromRange, type SessionStatus } from '@/lib/media/resumable-upload'

/**
 * The server's half of a resumable compose upload (#3498): reading where a
 * Cloud Storage upload session stands.
 *
 * The browser sends the chunks itself (`resumable-upload.ts`) and reads the
 * bytes held from each 308. Before it resumes a session, after a dropped
 * connection or on Retry, it asks here: an empty status PUT from the browser
 * is one more request a flaky connection can lose, and the server's answer
 * does not depend on what the browser may read. It takes the session URL from
 * the client, so the URL must be one of ours before anything is sent to it.
 */

/**
 * The session URL `createResumableUpload` returned for this bucket, or null.
 * Only the JSON API's upload endpoint on Google's host, for this bucket, with
 * an upload id; and where the URL names the object, under this workspace.
 */
export function parseSessionUrl(raw: unknown, bucketName: string, workspaceId: string): URL | null {
  if (typeof raw !== 'string' || raw.length > 4096) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    // error-reporting: log-only — a malformed URL from the client is refused below
    return null
  }
  if (url.protocol !== 'https:' || url.hostname !== 'storage.googleapis.com' || url.port !== '') return null
  if (url.username || url.password) return null
  if (url.pathname !== `/upload/storage/v1/b/${encodeURIComponent(bucketName)}/o`) return null
  if (url.searchParams.get('uploadType') !== 'resumable' || !url.searchParams.get('upload_id')) return null
  const name = url.searchParams.get('name')
  if (name !== null && !name.startsWith(`workspaces/${workspaceId}/`)) return null
  return url
}

/** The session is gone: expired (a week) or cancelled. */
export type SessionReading = SessionStatus | { gone: true }

/**
 * Ask the bucket where the session stands: an empty PUT with
 * `Content-Range: bytes *\/<size>` answers 308 with the bytes held, or 200/201
 * when the object is complete.
 */
export async function readSessionStatus(
  url: URL,
  size: number,
  fetchImpl: typeof fetch = fetch
): Promise<SessionReading> {
  const res = await fetchImpl(url.toString(), {
    method: 'PUT',
    headers: { 'Content-Range': `bytes */${size}` },
    body: '',
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  })
  if (res.status === 200 || res.status === 201) return { complete: true }
  if (res.status === 404 || res.status === 410) return { gone: true }
  if (res.status === 308) return { complete: false, offset: offsetFromRange(res.headers.get('Range')) ?? 0 }
  throw new Error(`Upload session status answered ${res.status}`)
}
