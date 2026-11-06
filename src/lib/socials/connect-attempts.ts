import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { instagramLoginProps, type InstagramLoginType } from '@/lib/socials/instagram-login-type'

/**
 * A server-side record of every social connect attempt.
 *
 * `social_connect_started` fires as the user leaves for the provider, and the
 * only thing that ever said "they never came back" was the browser: a
 * sessionStorage note on Connections, read in the same tab, within ten
 * minutes. An MCP connect link, a closed tab, a second device or a picker the
 * user walked away from left `started` with no partner at all.
 *
 * So the connect route writes one document per attempt, the callbacks close it,
 * and `/api/cron/connect-sweep` turns whatever is still open after
 * `ABANDON_AFTER_MS` into `social_connect_abandoned` with
 * `detected_by: 'server_sweep'`, for every surface.
 *
 * Every write here is fail-soft: a connect must never fail because its
 * bookkeeping did. The documents carry `expireAt` (Firestore TTL) so nothing
 * here needs a cleanup job.
 *
 * Status moves `open` -> `picker` (LinkedIn/YouTube handed off to the account
 * picker) -> `connected` | `failed` | `abandoned`, or `superseded` when the
 * same user starts the same platform again before this one ended.
 */

export const CONNECT_ATTEMPTS_COLLECTION = 'social_connect_attempts'

export type ConnectAttemptStatus =
  | 'open'
  | 'picker'
  | 'connected'
  | 'failed'
  | 'abandoned'
  | 'superseded'

/** Statuses the sweep and the closers still consider live. */
const LIVE_STATUSES: ConnectAttemptStatus[] = ['open', 'picker']

/** How long a document outlives its attempt before Firestore TTL deletes it. */
const ATTEMPT_TTL_MS = 7 * 24 * 60 * 60 * 1000

/**
 * An attempt still live after this long is abandoned. Generous on purpose: an
 * Instagram user switching to a Professional account mid-connect can take
 * several minutes, and a false abandon is worse than a late one.
 */
export const ABANDON_AFTER_MS = 30 * 60 * 1000

/** Bounded per run; at every-15-minutes this is far above any real backlog. */
export const SWEEP_BATCH_SIZE = 200

/** A user retrying the same platform leaves a few live attempts, never many. */
const CLOSE_BATCH_SIZE = 20

export async function recordConnectAttempt(args: {
  userId: string
  workspaceId: string
  platform: string
  isReconnect: boolean
  surface: 'web' | 'mcp' | 'client_link'
  /** Instagram only: the flow it was sent through, for the sweep's `login_type`. */
  loginType?: InstagramLoginType
}): Promise<void> {
  try {
    // A new click replaces the user's earlier live attempt on this platform:
    // one person clicking Connect six times in ten minutes was six
    // "abandoned" events, which made one stuck person read as a wall. Only the last attempt of a burst can now be abandoned.
    await moveLiveAttempts(args.userId, args.platform, ['open'], 'superseded')
    const startedAt = Timestamp.now()
    await getAdminDb()
      .collection(CONNECT_ATTEMPTS_COLLECTION)
      .add({
        userId: args.userId,
        workspaceId: args.workspaceId,
        platform: args.platform,
        isReconnect: args.isReconnect,
        surface: args.surface,
        ...(args.loginType ? { loginType: args.loginType } : {}),
        startedAt,
        status: 'open',
        expireAt: Timestamp.fromMillis(startedAt.toMillis() + ATTEMPT_TTL_MS),
      })
  } catch (error) {
    // error-reporting: log-only — bookkeeping for the abandon sweep; the
    // connect it records must go ahead without it, and the started event has
    // already counted the attempt.
    console.error('[connect-attempts] record failed', error)
  }
}

async function moveLiveAttempts(
  userId: string,
  platform: string,
  from: ConnectAttemptStatus[],
  to: ConnectAttemptStatus
): Promise<number> {
  const db = getAdminDb()
  const snap = await db
    .collection(CONNECT_ATTEMPTS_COLLECTION)
    .where('userId', '==', userId)
    .where('platform', '==', platform)
    .where('status', 'in', from)
    .limit(CLOSE_BATCH_SIZE)
    .get()
  if (snap.empty) return 0
  const batch = db.batch()
  const now = Timestamp.now()
  for (const doc of snap.docs) {
    batch.update(doc.ref, to === 'picker' ? { status: to, pickerAt: now } : { status: to, resolvedAt: now })
  }
  await batch.commit()
  return snap.size
}

/**
 * The attempt ended, one way or the other. Closes every live attempt for the
 * pair, because a user who clicked Connect twice made two documents and one
 * callback.
 */
export async function closeConnectAttempts(args: {
  userId: string
  platform: string
  status: 'connected' | 'failed'
}): Promise<void> {
  try {
    await moveLiveAttempts(args.userId, args.platform, LIVE_STATUSES, args.status)
  } catch (error) {
    // error-reporting: log-only — bookkeeping; the worst case is one spurious
    // abandon from the sweep, and the callback this runs in must not fail.
    console.error('[connect-attempts] close failed', error)
  }
}

/**
 * The provider called back and the user is now choosing accounts in our
 * picker. Still live — walking away from the picker is an abandon too — but
 * at a different stage, which the sweep reports.
 */
export async function markConnectAttemptsAtPicker(args: {
  userId: string
  platform: string
}): Promise<void> {
  try {
    await moveLiveAttempts(args.userId, args.platform, ['open'], 'picker')
  } catch (error) {
    // error-reporting: log-only — bookkeeping; a missed mark only reports the
    // abandon at the wrong stage, and the callback must still redirect.
    console.error('[connect-attempts] picker mark failed', error)
  }
}

function toMillis(value: unknown): number | null {
  if (value && typeof (value as Timestamp).toMillis === 'function') {
    return (value as Timestamp).toMillis()
  }
  return null
}

/**
 * Emit `social_connect_abandoned` for every attempt live past
 * `ABANDON_AFTER_MS`, then close it as `abandoned`. Throws on a Firestore
 * failure; the cron route reports it.
 */
export async function sweepAbandonedConnectAttempts(
  nowMs: number = Date.now()
): Promise<{ attemptsSwept: number; batchFull: boolean }> {
  const db = getAdminDb()
  const cutoff = Timestamp.fromMillis(nowMs - ABANDON_AFTER_MS)
  const snap = await db
    .collection(CONNECT_ATTEMPTS_COLLECTION)
    .where('status', 'in', LIVE_STATUSES)
    .where('startedAt', '<', cutoff)
    .orderBy('startedAt', 'asc')
    .limit(SWEEP_BATCH_SIZE)
    .get()

  const resolvedAt = Timestamp.fromMillis(nowMs)
  // Sequential: `captureServer` flushes per call, and a run is at most a
  // couple of hundred small writes.
  for (const doc of snap.docs) {
    const data = doc.data()
    const startedMs = toMillis(data.startedAt)
    await captureServer(data.userId, EVENTS.SOCIAL_CONNECT_ABANDONED, {
      platform: data.platform,
      workspace_id: data.workspaceId ?? null,
      connect_surface: data.surface ?? null,
      is_reconnect: data.isReconnect === true,
      stage: data.status === 'picker' ? 'picker' : 'provider',
      detected_by: 'server_sweep',
      ...instagramLoginProps(data.platform, data.loginType),
      ...(startedMs !== null ? { minutes_open: Math.round((nowMs - startedMs) / 60000) } : {}),
    })
    await doc.ref.update({ status: 'abandoned', resolvedAt })
  }

  return { attemptsSwept: snap.size, batchFull: snap.size >= SWEEP_BATCH_SIZE }
}
