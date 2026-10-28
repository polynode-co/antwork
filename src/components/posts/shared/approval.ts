import type { PostApproval, ScheduledPost } from '@/types/database'

/**
 * The browser's half of approvals (Agency): reading a post's `approval`, and
 * sending a reviewer's answer to `POST /api/posts/[postId]/approval`.
 *
 * Pure apart from `sendDecision`, so the posts table, the approval bar and the
 * post details all read a held post the same way and the tests can pin it.
 */

/**
 * A date out of whatever the approval's timestamps arrive as. The posts list
 * converts only the post's own top-level dates, so `approval.requestedAt`
 * comes through as a Firestore Timestamp, `{seconds}`, `{_seconds}` or ISO.
 */
export function approvalDate(value: unknown): Date | null {
  if (!value) return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
  if (typeof value === 'string' || typeof value === 'number') {
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? null : parsed
  }
  if (typeof value === 'object') {
    const v = value as { toDate?: unknown; seconds?: unknown; _seconds?: unknown }
    if (typeof v.toDate === 'function') return approvalDate((v.toDate as () => Date)())
    if (typeof v.seconds === 'number') return new Date(v.seconds * 1000)
    if (typeof v._seconds === 'number') return new Date(v._seconds * 1000)
  }
  return null
}

export function approvalOf(post: Pick<ScheduledPost, 'approval'>): PostApproval | null {
  const a = post.approval
  return a && typeof a === 'object' && !Array.isArray(a) ? a : null
}

/**
 * Whether approving this held post now would miss the time it asked for.
 *
 * `approvePost` publishes a post whose time has passed right away. A reviewer
 * may not want that (a "Friday 9:00" post approved on Saturday), so the UI
 * asks first: publish now, or pick a new time. A post that asked to go out
 * "now" never passes: going out now is what it asked for.
 */
export function intentHasPassed(post: Pick<ScheduledPost, 'status' | 'approval'>, now: Date): boolean {
  if (post.status !== 'pending_approval') return false
  const intent = approvalOf(post)?.intent
  if (!intent || intent.kind !== 'at') return false
  const at = approvalDate(intent.at)
  return !!at && at.getTime() <= now.getTime()
}

/** The latest request among held posts, for the approval bar's "sent 2 hours ago". */
export function latestRequest(posts: Array<Pick<ScheduledPost, 'approval'>>): Date | null {
  let latest: Date | null = null
  for (const post of posts) {
    const at = approvalDate(approvalOf(post)?.requestedAt)
    if (at && (!latest || at > latest)) latest = at
  }
  return latest
}

export type Decision = 'approve' | 'changes'

/**
 * What the reviewer sees after answering. The route's codes, read into the
 * few outcomes the UI words differently.
 */
export type DecisionResult =
  | { kind: 'approved'; sent: 'scheduled' | 'published_now'; at: Date | null }
  | { kind: 'changes_sent' }
  /** The picked time has passed: pick another, or publish now. */
  | { kind: 'needs_time' }
  /** The picked time is beyond the scheduling window. */
  | { kind: 'too_far' }
  /** Someone else answered first, or the post is gone. The list is stale. */
  | { kind: 'stale' }
  | { kind: 'forbidden' }
  /** The replayed send was refused (quota, daily cap, spacing, a platform rule). The post stays pending. */
  | { kind: 'refused'; code: string | null; message: string | null }

/** Reads the route's answer. Pure: `sendDecision` feeds it the response. */
export function readDecisionResponse(status: number, body: unknown, decision: Decision): DecisionResult {
  const data = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const code = typeof data.code === 'string' ? data.code : null
  if (status >= 200 && status < 300 && data.success === true) {
    if (decision === 'changes') return { kind: 'changes_sent' }
    const at = typeof data.at === 'string' ? approvalDate(data.at) : null
    return { kind: 'approved', sent: data.sent === 'scheduled' ? 'scheduled' : 'published_now', at }
  }
  if (code === 'invalid_time') return data.reason === 'too_far' ? { kind: 'too_far' } : { kind: 'needs_time' }
  if (code === 'not_pending' || code === 'not_found' || status === 404) return { kind: 'stale' }
  if (code === 'forbidden' || status === 403) return { kind: 'forbidden' }
  return { kind: 'refused', code, message: typeof data.error === 'string' ? data.error : null }
}

/** Sends one answer. Network failures throw, for the caller to report. */
export async function sendDecision(
  token: string,
  postId: string,
  input: { decision: Decision; note?: string; at?: Date },
): Promise<DecisionResult> {
  const response = await fetch(`/api/posts/${encodeURIComponent(postId)}/approval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({
      decision: input.decision,
      ...(input.note ? { note: input.note } : {}),
      ...(input.at ? { at: input.at.toISOString() } : {}),
    }),
  })
  // error-reporting: log-only — a body that will not parse is read as a coded refusal with no message.
  const body = await response.json().catch(() => null)
  return readDecisionResponse(response.status, body, input.decision)
}

/**
 * Whether `/api/posts/update` held the send for approval rather than
 * scheduling it: its success body says `status: 'pending_approval'`. Every
 * caller that toasts "scheduled" checks this first.
 */
export function heldForApproval(body: unknown): boolean {
  return !!body && typeof body === 'object' && (body as { status?: unknown }).status === 'pending_approval'
}
