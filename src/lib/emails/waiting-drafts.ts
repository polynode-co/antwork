import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { getPostHogServerClient } from '@/lib/posthog-server-client'
import { identifyServer } from '@/lib/server-analytics'
import { reportServerError } from '@/lib/server-error-reporting'
import { platformHold } from '@/lib/socials/platform-hold'
import { canInWorkspace } from '@/lib/workspace-access'

/**
 * How many drafts are waiting for someone about to get the "went quiet" email
 * (`lifecycle/went-quiet.ts`), written on the person just before it sends.
 *
 * The email goes 7 days after a person's last `post_published`. PostHog cannot
 * see drafts, and a count kept up to date by every draft write would go stale
 * at the first path that forgot it. So nothing is kept: the 15-minute sweep
 * (`/api/cron/connect-sweep`) finds the posts published 7 days ago, give or
 * take the window below, and counts their owners' drafts from the posts
 * themselves, again on every run until the email has gone.
 *
 * `waiting_drafts_for` names the posts the count was made for, and the email
 * uses it only when it names the post that started its own 7 days. A count
 * left from an earlier quiet week, or never made because the sweep did not
 * run, therefore reads as unknown, and the email says nothing about drafts.
 */

const MINUTE = 60_000

/** The workflow's wait (`WENT_QUIET_WORKFLOW`, `wait_quiet`). */
export const QUIET_MS = 7 * 24 * 60 * MINUTE

/** Counting starts this long before the 7 days are up: two sweeps' worth, so one always lands in time. */
export const COUNT_BEFORE_MS = 30 * MINUTE

/** And goes on this long after, because the wait starts at the event, which follows `publishedAt`. */
export const COUNT_AFTER_MS = 45 * MINUTE

/** Owners counted at once. */
const CONCURRENCY = 10

type Json = Record<string, unknown>

export interface WaitingDrafts {
  count: number
  /** The workspace holding them, which the email's button opens; null when there are none. */
  workspaceId: string | null
}

const millis = (value: unknown): number | null =>
  value instanceof Timestamp ? value.toMillis() : value instanceof Date ? value.getTime() : null

/** A draft with something in it: the composer can save one that is still blank. */
function hasContent(post: Json): boolean {
  const content = (post.content ?? {}) as { text?: unknown; mediaUrls?: unknown }
  const text = typeof content.text === 'string' && content.text.trim() !== ''
  return text || (Array.isArray(content.mediaUrls) && content.mediaUrls.length > 0)
}

/** The workspace's accounts that can publish today: connected, token alive, not held by the platform. */
async function publishableAccounts(workspaceId: string): Promise<Set<string>> {
  const snap = await getAdminDb()
    .collection('social_accounts')
    .where('workspaceId', '==', workspaceId)
    .where('isActive', '==', true)
    .get()
  return new Set(
    snap.docs
      .filter((doc) => doc.get('tokenHealthStatus') !== 'needs_reconnection' && !platformHold(doc.data()))
      .map((doc) => doc.id)
  )
}

/**
 * The drafts `uid` can open and publish, in the one workspace the email opens:
 * the one they last published in when it has any, else the one with the most.
 *
 * Left out: deleted and blank drafts, drafts in a workspace they can no longer
 * send from, and drafts on an account that is gone or needs reconnecting.
 */
export async function countWaitingDrafts(uid: string, lastWorkspaceId: string | null): Promise<WaitingDrafts> {
  const snap = await getAdminDb().collection('posts').where('ownerId', '==', uid).where('status', '==', 'draft').get()

  const byWorkspace = new Map<string, Json[]>()
  for (const doc of snap.docs) {
    const post = doc.data() as Json
    if (post.deletedAt || typeof post.workspaceId !== 'string' || !post.workspaceId || !hasContent(post)) continue
    byWorkspace.set(post.workspaceId, [...(byWorkspace.get(post.workspaceId) ?? []), post])
  }

  let best: WaitingDrafts = { count: 0, workspaceId: null }
  for (const [workspaceId, drafts] of byWorkspace) {
    if (!(await canInWorkspace(uid, workspaceId, 'send_post'))) continue
    const accounts = await publishableAccounts(workspaceId)
    // A draft with no account yet can go to any of them.
    const count = drafts.filter((d) => (d.accountId ? accounts.has(d.accountId as string) : accounts.size > 0)).length
    if (count === 0) continue
    if (workspaceId === lastWorkspaceId) return { count, workspaceId }
    if (count > best.count) best = { count, workspaceId }
  }
  return best
}

/** Whether they published again after the window, so no email is coming. */
async function publishedSince(uid: string, sinceMs: number): Promise<boolean> {
  // By `scheduledFor`, which has the index. A later publish it misses (a retry
  // of an older slot) only costs a count nobody reads.
  const snap = await getAdminDb()
    .collection('posts')
    .where('ownerId', '==', uid)
    .where('status', '==', 'published')
    .where('scheduledFor', '>', Timestamp.fromMillis(sinceMs))
    .select('publishedAt')
    .get()
  return snap.docs.some((doc) => (millis(doc.get('publishedAt')) ?? 0) > sinceMs)
}

export interface WaitingDraftsRun {
  /** People whose 7 quiet days are about to end, or just did. */
  quiet: number
  /** Of those, the ones with drafts waiting. */
  withDrafts: number
}

/** One sweep: count for everyone whose email is due, and write it on the person. */
export async function sweepWaitingDrafts(nowMs: number = Date.now()): Promise<WaitingDraftsRun> {
  const run: WaitingDraftsRun = { quiet: 0, withDrafts: 0 }
  // No PostHog, no email to count for.
  if (!getPostHogServerClient()) return run

  const from = nowMs - QUIET_MS - COUNT_AFTER_MS
  const to = nowMs - QUIET_MS + COUNT_BEFORE_MS
  const snap = await getAdminDb()
    .collection('posts')
    .where('status', '==', 'published')
    .where('publishedAt', '>', Timestamp.fromMillis(from))
    .where('publishedAt', '<=', Timestamp.fromMillis(to))
    .orderBy('publishedAt', 'asc')
    .select('ownerId', 'workspaceId')
    .get()

  // Every post in the window, not only the last: versions of one post publish
  // seconds apart, and any of them can be the one the email started from.
  const owners = new Map<string, { postIds: string[]; workspaceId: string | null }>()
  for (const doc of snap.docs) {
    const uid = doc.get('ownerId')
    if (typeof uid !== 'string' || !uid) continue
    const workspaceId = doc.get('workspaceId')
    owners.set(uid, {
      postIds: [...(owners.get(uid)?.postIds ?? []), doc.id],
      workspaceId: typeof workspaceId === 'string' ? workspaceId : null,
    })
  }

  let failed = 0
  let firstError: unknown = null
  const entries = [...owners]
  for (let i = 0; i < entries.length; i += CONCURRENCY) {
    await Promise.all(
      entries.slice(i, i + CONCURRENCY).map(async ([uid, last]) => {
        try {
          if (await publishedSince(uid, to)) return
          const waiting = await countWaitingDrafts(uid, last.workspaceId)
          run.quiet += 1
          if (waiting.count > 0) run.withDrafts += 1
          await identifyServer(uid, {
            waiting_drafts: waiting.count,
            waiting_drafts_workspace_id: waiting.workspaceId,
            waiting_drafts_for: last.postIds,
          })
        } catch (error) {
          // error-reporting: log-only — counted here and reported once below;
          // without a count the email does not mention drafts.
          failed += 1
          firstError ??= error
        }
      })
    )
  }
  if (firstError) await reportServerError(firstError, 'cron.waiting_drafts.count', { failed, owners: owners.size })
  return run
}
