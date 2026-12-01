/**
 * What the page says when `POST /api/workspace/[id]/media/ingest` refused a
 * link: the composer's "Add from a link" and a pasted or dropped image link.
 *
 * The route answers the API's code (`ingest-errors.ts`) with the API's English
 * message, written for API callers (it names `upload`), so the page keeps its
 * own translated text per code, under `media.paste.failures`. A code with no
 * text of its own, or a failure with no code (the network), gets `generic`.
 * `storage_limit_reached` is not here: it has its own toast with "See plans"
 * (`storage-limit-client.ts`).
 */

import { MAX_IMAGE_UPLOAD_BYTES } from '@/lib/media/upload-limits'

/** A key under `media.paste.failures`, and the values its text takes. */
export interface LinkFailureText {
  key: string
  values?: Record<string, string | number>
}

const PRIVATE_LINK_KEYS: Record<string, string> = {
  google_drive: 'privateGoogleDrive',
  google_docs: 'privateGoogleDocs',
  dropbox: 'privateDropbox',
  onedrive: 'privateOneDrive',
}

/** A Google Drive `private_link` whose answer said why. */
const DRIVE_REASON_KEYS: Record<string, string> = {
  restricted: 'driveRestricted',
  not_found: 'driveNotFound',
  quota_exceeded: 'driveQuotaExceeded',
}

const DESIGN_TOOL_NAMES: Record<string, string> = { canva: 'Canva', invideo: 'InVideo' }

const SIMPLE_KEYS: Record<string, string> = {
  not_a_file: 'notAFile',
  folder_link: 'folderLink',
  unsupported_type: 'unsupportedType',
  empty_file: 'emptyFile',
  blocked_url: 'blockedUrl',
  fetch_timeout: 'fetchTimeout',
  fetch_failed: 'fetchFailed',
  url_ingest_rate_limited: 'rateLimited',
}

const MB = (bytes: number) => Math.round(bytes / (1024 * 1024))

function bodyOf(error: unknown): { code?: string; body: Record<string, unknown> } {
  if (typeof error !== 'object' || error === null) return { body: {} }
  const { code, body } = error as { code?: unknown; body?: unknown }
  return {
    code: typeof code === 'string' ? code : undefined,
    body: typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {},
  }
}

export function linkFailureText(error: unknown): LinkFailureText {
  const { code, body } = bodyOf(error)
  const provider = typeof body.provider === 'string' ? body.provider : undefined
  switch (code) {
    case 'private_link': {
      const reason = typeof body.reason === 'string' ? DRIVE_REASON_KEYS[body.reason] : undefined
      if ((provider ?? 'google_drive') === 'google_drive' && reason) return { key: reason }
      return { key: PRIVATE_LINK_KEYS[provider ?? 'google_drive'] ?? 'privateGoogleDrive' }
    }
    case 'design_link':
      return { key: 'designLink', values: { tool: DESIGN_TOOL_NAMES[provider ?? 'canva'] ?? 'Canva' } }
    case 'too_large':
      if (typeof body.maxSize !== 'number' || body.maxSize <= 0) return { key: 'tooLarge' }
      // An image over the image cap is too big however it comes in; a video
      // or PDF over the link cap can still be uploaded, up to a larger one.
      return body.maxSize <= MAX_IMAGE_UPLOAD_BYTES
        ? { key: 'imageTooLarge', values: { limit: MB(body.maxSize) } }
        : { key: 'tooLargeForLink', values: { limit: MB(body.maxSize) } }
    case 'remote_http_error':
      return typeof body.hostStatus === 'number'
        ? { key: 'hostErrorWithStatus', values: { status: body.hostStatus } }
        : { key: 'hostError' }
    default:
      return { key: (code && SIMPLE_KEYS[code]) || 'generic' }
  }
}
