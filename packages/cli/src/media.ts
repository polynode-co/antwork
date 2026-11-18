import { statSync } from 'node:fs'
import { basename, extname } from 'node:path'

import { UsageError } from './args.js'
import { callTool } from './mcp.js'
import { UploadRefused, uploadFile } from './upload.js'

/**
 * `antwork media add <files...>`: many local files into the media library.
 *
 * Clip channels upload a day's batch of videos at once, and one `antwork
 * upload` (an `add_media(upload=...)` ticket plus a PUT) per file is dozens of
 * round trips run by hand. This is the same ticket and PUT per file, run a few
 * at a time, with every file checked before the first byte moves. No new MCP
 * tool: each file is still one `add_media` call.
 */

/**
 * What the upload endpoint accepts, by file extension.
 *
 * The server reads the type from the bytes (`app/uploads/router.py`); this is
 * only the early refusal, so a `.txt` in a glob fails before anything uploads
 * rather than after the videos ahead of it. The set is
 * `_ALLOWED_UPLOAD_MIMES_*` in `agent-service/app/storage/firebase_storage.py`.
 */
export const MEDIA_TYPES: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
}

/**
 * `uploadLimits` in `src/lib/platforms/common/platform-rules.json`, the numbers
 * the server refuses at. Written out because the published package carries no
 * repo files; `cli.test.ts` fails when they drift.
 */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const MAX_VIDEO_PDF_BYTES = 1024 * 1024 * 1024

/** Uploads in flight at once: enough to fill a home uplink, few enough not to starve each PUT. */
export const UPLOAD_CONCURRENCY = 3

export interface PlannedFile {
  path: string
  name: string
  mimeType: string
  byteSize: number
}

function mb(bytes: number): string {
  return bytes >= 1024 * 1024 * 1024 ? `${Math.round(bytes / (1024 * 1024 * 1024))} GB` : `${Math.round(bytes / (1024 * 1024))} MB`
}

/**
 * Check every file before any upload. All problems are reported together, as a
 * UsageError (exit 2): a batch of 40 that stops on the third bad name, then the
 * seventh, is 40 files re-run three times.
 */
export function planFiles(paths: string[]): PlannedFile[] {
  const problems: string[] = []
  const planned: PlannedFile[] = []
  for (const path of paths) {
    let size: number
    try {
      const stat = statSync(path)
      if (!stat.isFile()) {
        problems.push(`${path}: not a file`)
        continue
      }
      size = stat.size
    } catch {
      problems.push(
        /[*?[]/.test(path)
          ? `${path}: no such file (a quoted pattern is not expanded; leave it unquoted)`
          : `${path}: no such file`
      )
      continue
    }
    const mimeType = MEDIA_TYPES[extname(path).toLowerCase()]
    if (!mimeType) {
      problems.push(`${path}: not a supported type (images: png, jpg, gif, webp, avif; video: mp4, mov, webm; pdf)`)
      continue
    }
    const cap = mimeType.startsWith('image/') ? MAX_IMAGE_BYTES : MAX_VIDEO_PDF_BYTES
    if (size === 0) {
      problems.push(`${path}: empty file`)
      continue
    }
    if (size > cap) {
      problems.push(`${path}: ${mb(size)} is over the ${mb(cap)} limit for ${mimeType.startsWith('image/') ? 'images' : 'video and PDF'}`)
      continue
    }
    planned.push({ path, name: basename(path), mimeType, byteSize: size })
  }
  if (problems.length) {
    throw new UsageError(`Nothing was uploaded. Fix these first:\n  ${problems.join('\n  ')}`)
  }
  return planned
}

/**
 * How `--attach` maps files to posts.
 *
 *   one id per file  file i goes on post i, attached by its own upload (a clip per post)
 *   a single id      every file goes on that post, in the order given (a carousel)
 *
 * Anything else is ambiguous and refused. The single-post case attaches once,
 * after every upload, with `add_media(media_ids=...)`: uploads finish in any
 * order, and the order of a carousel is the order the user typed.
 */
export type AttachMode = { kind: 'none' } | { kind: 'paired'; postIds: string[] } | { kind: 'together'; postId: string }

export function parseAttach(raw: string | undefined, fileCount: number): AttachMode {
  if (raw === undefined) return { kind: 'none' }
  const postIds = raw.split(/[\s,]+/).filter(Boolean)
  if (postIds.length === 0) throw new UsageError('--attach needs at least one post id')
  if (postIds.length === fileCount) return { kind: 'paired', postIds }
  if (postIds.length === 1) return { kind: 'together', postId: postIds[0] as string }
  throw new UsageError(
    `--attach has ${postIds.length} post ids for ${fileCount} files. Give one post id per file (in the same order), or a single post id for all of them.`
  )
}

export interface FileResult {
  file: string
  status: 'uploaded' | 'failed' | 'skipped'
  mediaId?: string
  url?: string
  type?: string
  byteSize?: number
  attached?: string[]
  notAttached?: unknown[]
  error?: string
}

export interface BatchResult {
  uploaded: number
  failed: number
  skipped: number
  results: FileResult[]
  /** The command that finishes the batch, when something did not upload. */
  retry?: string
  /** The single-post attach, run after every upload (`--attach` with one id). */
  attach?: { postId: string; status: 'attached' | 'failed' | 'skipped'; attached?: string[]; notAttached?: unknown[]; error?: string }
}

/**
 * A refusal every later file would meet too. Starting them anyway would turn
 * one message (storage full, the workspace is ambiguous, the token lost its
 * scope) into one per file, and burn the failed-upload allowance.
 *
 * Every failure of the ticket call itself is one: the file's own checks ran
 * here before it, so what is left is the workspace, the account or the server.
 */
function stopsTheBatch(error: unknown): boolean {
  if (error instanceof UploadRefused) return error.code === 'storage_limit_reached' || error.code === 'rate_limited'
  return true
}

export interface BatchOptions {
  attach?: AttachMode
  workspaceId?: string
  concurrency?: number
  /** Called as each file settles, for progress lines. */
  onSettled?: (result: FileResult, done: number, total: number) => void
}

export async function addMedia(files: PlannedFile[], options: BatchOptions = {}): Promise<BatchResult> {
  const { attach = { kind: 'none' }, workspaceId, concurrency = UPLOAD_CONCURRENCY, onSettled } = options
  const results: FileResult[] = files.map((f) => ({ file: f.path, status: 'skipped' }))
  let next = 0
  let done = 0
  let stopped: string | undefined

  async function worker(): Promise<void> {
    while (stopped === undefined && next < files.length) {
      const index = next++
      const file = files[index] as PlannedFile
      let result: FileResult
      try {
        const body = (await uploadFile(file.path, {
          byteSize: file.byteSize,
          mimeType: file.mimeType,
          postIds: attach.kind === 'paired' ? [attach.postIds[index] as string] : [],
          workspaceId,
        })) as Record<string, unknown>
        result = {
          file: file.path,
          status: 'uploaded',
          mediaId: typeof body.mediaId === 'string' ? body.mediaId : undefined,
          url: typeof body.url === 'string' ? body.url : undefined,
          type: typeof body.type === 'string' ? body.type : undefined,
          byteSize: typeof body.byteSize === 'number' ? body.byteSize : file.byteSize,
          ...(attach.kind === 'paired'
            ? {
                attached: Array.isArray(body.attached) ? (body.attached as string[]) : [],
                notAttached: Array.isArray(body.notAttached) ? body.notAttached : [],
              }
            : {}),
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        result = { file: file.path, status: 'failed', error: message }
        if (stopsTheBatch(error) && stopped === undefined) stopped = message
      }
      results[index] = result
      done++
      onSettled?.(result, done, files.length)
    }
  }

  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, files.length)) }, worker))
  if (stopped !== undefined) {
    for (const r of results) if (r.status === 'skipped') r.error = `Not started: ${stopped}`
  }

  const batch: BatchResult = {
    uploaded: results.filter((r) => r.status === 'uploaded').length,
    failed: results.filter((r) => r.status === 'failed').length,
    skipped: results.filter((r) => r.status === 'skipped').length,
    results,
  }

  const left = results.flatMap((r, i) => (r.status === 'uploaded' ? [] : [i]))
  if (left.length) {
    // A carousel is attached as one set, so finishing it is the whole command
    // again; a paired file takes its own post id along.
    const indexes = attach.kind === 'together' ? files.map((_, i) => i) : left
    const ws = workspaceId ? ` --workspace ${quote(workspaceId)}` : ''
    const posts =
      attach.kind === 'paired'
        ? ` --attach ${indexes.map((i) => attach.postIds[i]).join(',')}`
        : attach.kind === 'together'
          ? ` --attach ${attach.postId}`
          : ''
    batch.retry = `antwork media add ${indexes.map((i) => quote(files[i]!.path)).join(' ')}${posts}${ws}`
  }

  if (attach.kind === 'together') {
    // A carousel missing a slide is a different post: attach only a full set,
    // as add_media(urls=...) does on the server.
    if (batch.uploaded !== files.length) {
      batch.attach = { postId: attach.postId, status: 'skipped', error: 'Not every file uploaded, so none was attached.' }
    } else {
      try {
        const res = (await callTool('add_media', {
          media_ids: results.map((r) => r.mediaId),
          attach_to_post_ids: [attach.postId],
          ...(workspaceId ? { workspace_id: workspaceId } : {}),
        })) as Record<string, unknown>
        const notAttached = Array.isArray(res.notAttached) ? res.notAttached : []
        batch.attach = {
          postId: attach.postId,
          status: notAttached.length ? 'failed' : 'attached',
          attached: Array.isArray(res.attached) ? (res.attached as string[]) : [],
          notAttached,
        }
      } catch (error) {
        batch.attach = { postId: attach.postId, status: 'failed', error: (error as Error).message }
      }
    }
  }
  return batch
}

/** Exit 1 unless every file uploaded and landed on every post it was meant for. */
export function batchSucceeded(batch: BatchResult): boolean {
  if (batch.failed || batch.skipped) return false
  if (batch.results.some((r) => r.notAttached && r.notAttached.length)) return false
  return !batch.attach || batch.attach.status === 'attached'
}

function reason(entry: unknown): string {
  if (entry && typeof entry === 'object') {
    const e = entry as { message?: unknown; reason?: unknown }
    if (typeof e.message === 'string') return e.message
    if (typeof e.reason === 'string') return e.reason
  }
  return 'not attached'
}

export function progressLine(result: FileResult, done: number, total: number): string {
  const head = `[${done}/${total}]`
  if (result.status === 'uploaded') return `${head} uploaded ${result.file}${result.mediaId ? ` (${result.mediaId})` : ''}`
  return `${head} failed   ${result.file}: ${result.error ?? 'unknown error'}`
}

/** The human summary: one row per file, then what went wrong, if anything. */
export function formatBatch(batch: BatchResult): string {
  const rows = batch.results.map((r) => {
    const notAttached = r.notAttached?.length ? `not attached: ${r.notAttached.map(reason).join('; ')}` : ''
    const detail =
      r.status === 'uploaded'
        ? [r.url ?? '', r.attached?.length ? `on ${r.attached.join(', ')}` : '', notAttached].filter(Boolean).join('  ')
        : (r.error ?? '')
    return [r.file, r.status, r.mediaId ?? '-', detail]
  })
  const header = ['FILE', 'STATUS', 'MEDIA ID', 'URL / ERROR']
  const widths = [0, 1, 2].map((i) => Math.max(header[i]!.length, ...rows.map((row) => row[i]!.length)))
  const line = (cells: string[]) =>
    cells.map((c, i) => (i < 3 ? c.padEnd(widths[i] as number) : c)).join('  ').trimEnd()
  const out = [line(header), ...rows.map(line)]

  if (batch.attach) {
    const a = batch.attach
    out.push(
      '',
      a.status === 'attached'
        ? `Attached all ${batch.uploaded} to post ${a.postId}, in order.`
        : `Not attached to post ${a.postId}: ${a.error ?? (a.notAttached ?? []).map(reason).join('; ')}`
    )
  }
  out.push('', `${batch.uploaded} uploaded, ${batch.failed} failed, ${batch.skipped} not started.`)
  if (batch.retry) out.push(`To finish: ${batch.retry}`)
  return out.join('\n')
}

function quote(path: string): string {
  return /^[\w./@%+=:,-]+$/.test(path) ? path : `'${path.replace(/'/g, `'\\''`)}'`
}
