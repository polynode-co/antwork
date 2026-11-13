import { openAsBlob, statSync } from 'node:fs'

import { UsageError } from './args.js'
import { ToolError, callTool } from './mcp.js'

/**
 * Upload a local file to the media library and attach it to posts.
 *
 * `add_media` takes a chat attachment, a public URL, library media or an
 * upload ticket, and only the ticket fits a file on this machine. Calling it
 * through `antwork tool` meant asking for the ticket, then PUTting the bytes
 * with curl, and nothing said so: on 2026-11-13 a CLI user called `add_media`
 * 15 times in 4 minutes without attaching anything. This is both steps.
 */
export async function upload(path: string, postIds: string[], workspaceId?: string): Promise<unknown> {
  let size: number
  try {
    const stat = statSync(path)
    if (!stat.isFile()) throw new UsageError(`${path} is not a file`)
    size = stat.size
  } catch (error) {
    if (error instanceof UsageError) throw error
    throw new UsageError(`Cannot read ${path}: ${(error as Error).message}`)
  }

  const ticket = (await callTool('add_media', {
    upload: { byte_size: size },
    ...(postIds.length ? { attach_to_post_ids: postIds } : {}),
    ...(workspaceId ? { workspace_id: workspaceId } : {}),
  })) as { uploadUrl?: unknown }
  if (typeof ticket?.uploadUrl !== 'string') {
    throw new ToolError('add_media did not return an upload address', ticket)
  }

  const res = await fetch(ticket.uploadUrl, {
    method: 'PUT',
    body: await openAsBlob(path),
    redirect: 'error',
    // Large videos: the server allows up to 1 GB per upload.
    signal: AbortSignal.timeout(15 * 60_000),
  })
  const text = await res.text()
  let body: unknown = text
  try {
    body = JSON.parse(text)
  } catch {
    // Not JSON: keep the text for the message below.
  }
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : undefined
  if (!res.ok || typeof error === 'string') {
    const message =
      (body && typeof body === 'object' && typeof (body as { message?: unknown }).message === 'string'
        ? (body as { message: string }).message
        : undefined) ??
      (typeof error === 'string' ? error : `Upload failed (HTTP ${res.status})`)
    throw new ToolError(message, body)
  }
  return body
}
