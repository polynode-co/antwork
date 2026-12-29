import { getAdminDb } from '@/lib/firebase-admin'
import { reportServerError } from '@/lib/server-error-reporting'
import { ingestUrl, type IngestFailureCode } from '@/lib/media/ingest-url'
import { isPinterestLink } from '@/lib/platforms/pinterest/link'
import { listPinterestBoards } from '@/lib/platforms/pinterest/boards'
import type { Platform } from '@/lib/platforms/common/text-validations'
import { createPosts, type CreatePostEntry } from '@/lib/posts/create-posts'
import { isBeyondWorkspaceHorizon } from '@/lib/posts/schedule-horizon'
import { MAX_MEDIA_PER_ROW, type PlannedTarget } from './plan'

/**
 * Write one batch of planned import rows. Server only.
 *
 * The browser sends rows in small batches (`IMPORT_BATCH_ROWS`) so each
 * request stays well inside Cloud Run's timeout while media links are fetched,
 * and shows progress between them.
 *
 * Every row goes through the doors the rest of Antwork uses:
 * - media links through `ingestUrl` (SSRF-safe fetch, byte sniffing, size and
 *   storage limits), into the workspace's library;
 * - posts through `createPosts` (account checks, plan caps, posting guards,
 *   readiness), one call per row, so a row's networks share a campaign and a
 *   refused row cannot touch another.
 */

/** Rows one request writes. Each may fetch up to `MAX_MEDIA_PER_ROW` links. */
export const IMPORT_BATCH_ROWS = 10

export interface ImportRowInput {
  line: number
  text: string
  mediaUrls: string[]
  scheduledFor: string | null
  asDraft: boolean
  targets: PlannedTarget[]
}

export type RowFailureCode =
  | 'invalid_row'
  | 'no_targets'
  | 'bad_date'
  | 'schedule_too_far'
  | 'media_failed'
  | 'refused'
  | 'failed'

export interface ImportRowResult {
  line: number
  status: 'created' | 'partial' | 'failed'
  /** One per target that was written. */
  posts: Array<{ accountId: string; platform: Platform | null; postId?: string; status: string; reason?: string; error?: string }>
  code?: RowFailureCode
  /** For `media_failed`: the link's failure (`not_a_file`, `too_large`, …). */
  mediaCode?: IngestFailureCode
  error?: string
  /** Kept the post, with a caveat (a Pinterest board name that matched nothing). */
  warnings: string[]
}

/** Validate the browser's row before trusting any of it. */
export function readRowInput(value: unknown): ImportRowInput | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.line !== 'number' || typeof v.text !== 'string' || typeof v.asDraft !== 'boolean') return null
  if (v.scheduledFor !== null && typeof v.scheduledFor !== 'string') return null
  if (!Array.isArray(v.mediaUrls) || !Array.isArray(v.targets)) return null
  const mediaUrls = v.mediaUrls.filter((u): u is string => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, MAX_MEDIA_PER_ROW)
  const targets: PlannedTarget[] = []
  for (const t of v.targets.slice(0, 20)) {
    if (!t || typeof t !== 'object') return null
    const tt = t as Record<string, unknown>
    if (typeof tt.accountId !== 'string' || typeof tt.platform !== 'string') return null
    const o = (tt.options && typeof tt.options === 'object' ? tt.options : {}) as Record<string, unknown>
    const str = (k: string) => (typeof o[k] === 'string' && (o[k] as string).trim() ? (o[k] as string).trim().slice(0, 500) : undefined)
    targets.push({
      accountId: tt.accountId,
      platform: tt.platform as Platform,
      options: {
        title: str('title'),
        link: str('link'),
        board: str('board'),
        publishType: o.publishType === 'story' ? 'story' : o.publishType === 'timeline' ? 'timeline' : undefined,
      },
    })
  }
  return {
    line: v.line,
    text: v.text.slice(0, 70_000),
    mediaUrls,
    scheduledFor: v.scheduledFor as string | null,
    asDraft: v.asDraft,
    targets,
  }
}

/** One Pinterest boards read per account per batch. */
type BoardCache = Map<string, Promise<Array<{ id: string; name: string }>>>

async function boardsFor(accountId: string, cache: BoardCache) {
  let pending = cache.get(accountId)
  if (!pending) {
    pending = (async () => {
      const snap = await getAdminDb().collection('social_accounts').doc(accountId).get()
      return listPinterestBoards(snap.data()?.accessToken as string | undefined)
    })().catch((error) => {
      // error-reporting: log-only — without the boards the pin keeps no board
      // and the publisher uses the first one, which the row's warning says.
      console.warn('[queue-import] pinterest boards lookup failed', error)
      return []
    })
    cache.set(accountId, pending)
  }
  return pending
}

/** A target's `platformMetadata` entry, in the keys each publisher reads. */
async function metadataFor(
  target: PlannedTarget,
  cache: BoardCache,
  warnings: string[]
): Promise<Record<string, unknown> | undefined> {
  const { options, platform } = target
  const meta: Record<string, unknown> = {}
  if (platform === 'youtube' && options.title) meta.title = options.title.slice(0, 100)
  if (platform === 'pinterest') {
    if (options.title) meta.pinTitle = options.title.slice(0, 100)
    if (options.link) {
      if (isPinterestLink(options.link)) meta.link = options.link
      else warnings.push('pinterest_link_invalid')
    }
    if (options.board) {
      const boards = await boardsFor(target.accountId, cache)
      const wanted = options.board.trim().toLowerCase()
      const board = boards.find((b) => b.name.trim().toLowerCase() === wanted)
      if (board) meta.boardId = board.id
      else warnings.push('pinterest_board_not_found')
    }
  }
  if ((platform === 'instagram' || platform === 'facebook') && options.publishType) meta.publishType = options.publishType
  return Object.keys(meta).length ? meta : undefined
}

export async function importRow(input: {
  ownerId: string
  workspaceId: string
  row: ImportRowInput
  boards: BoardCache
  now?: Date
}): Promise<ImportRowResult> {
  const { ownerId, workspaceId, row } = input
  const now = input.now ?? new Date()
  const base = { line: row.line, posts: [], warnings: [] as string[] }

  if (row.targets.length === 0) return { ...base, status: 'failed', code: 'no_targets' }

  let scheduledDate = now
  if (row.scheduledFor) {
    const parsed = new Date(row.scheduledFor)
    if (Number.isNaN(parsed.getTime())) return { ...base, status: 'failed', code: 'bad_date' }
    scheduledDate = parsed
  }
  // The planner already turned a past time into a draft; a clock between the
  // preview and this request can still cross it, and a draft is the safe side.
  const asDraft = row.asDraft || scheduledDate <= now
  // The billing owner's plan decides: Free 30 days ahead, paid any time.
  if (!asDraft && (await isBeyondWorkspaceHorizon(scheduledDate, workspaceId, ownerId, now))) {
    return { ...base, status: 'failed', code: 'schedule_too_far' }
  }

  // Media first: a post without the picture it was planned with is not the post.
  const mediaUrls: string[] = []
  for (const sourceUrl of row.mediaUrls) {
    const got = await ingestUrl({ workspaceId, userId: ownerId, sourceUrl, savedVia: 'web' })
    if (!got.ok) {
      return { ...base, status: 'failed', code: 'media_failed', mediaCode: got.failure.code }
    }
    mediaUrls.push(got.media.url)
  }

  const entries: CreatePostEntry[] = []
  for (const target of row.targets) {
    const meta = await metadataFor(target, input.boards, base.warnings)
    entries.push({
      ref: target.accountId,
      ...(meta ? { platformMetadata: { [target.accountId]: meta } } : {}),
    })
  }

  const result = await createPosts({
    ownerId,
    workspaceId,
    entries,
    content: { text: row.text, mediaUrls },
    scheduledDate,
    isDraft: asDraft,
    publishNow: false,
    status: asDraft ? 'draft' : 'scheduled',
    createdVia: 'web',
    surface: 'web_create',
    // The file names accounts; one that is not this workspace's takes nothing.
    requireResolvedAccount: true,
  })

  const posts = result.posts.map((p) => ({
    accountId: p.accountId ?? p.ref,
    platform: p.platform,
    postId: p.postId,
    status: p.status,
    reason: p.reason,
    error: p.error,
  }))
  const queued = result.queued.length
  if (queued === 0) {
    const error = Array.from(new Set(posts.map((p) => p.error).filter(Boolean))).join(' ') || undefined
    return { ...base, posts, status: 'failed', code: 'refused', error }
  }
  return { ...base, posts, status: queued === entries.length ? 'created' : 'partial' }
}

/** Write a batch, row by row; one row's failure is reported, never thrown at the others. */
export async function importRows(input: {
  ownerId: string
  workspaceId: string
  rows: ImportRowInput[]
}): Promise<ImportRowResult[]> {
  const boards: BoardCache = new Map()
  const results: ImportRowResult[] = []
  for (const row of input.rows) {
    try {
      results.push(await importRow({ ownerId: input.ownerId, workspaceId: input.workspaceId, row, boards }))
    } catch (error) {
      // Ours: every caller-side refusal came back as a result above.
      await reportServerError(error, 'api.workspace.import.row', {
        distinctId: input.ownerId,
        workspaceId: input.workspaceId,
        line: row.line,
      })
      results.push({ line: row.line, status: 'failed', code: 'failed', posts: [], warnings: [] })
    }
  }
  return results
}
