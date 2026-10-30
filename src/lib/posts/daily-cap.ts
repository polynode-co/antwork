import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { reportServerError } from '@/lib/server-error-reporting'
import type { SocialAccount } from '@/types/database'
import { DAILY_POST_CAPS, QUEUED_POST_CAPS, capTierFromUser, type CapTier } from '@/lib/posts/daily-cap-limits'

type Platform = SocialAccount['platform']

// The figures live in an import-free module so public pages can render them.
export { DAILY_POST_CAPS, QUEUED_POST_CAPS, capTierFromUser, type CapTier } from '@/lib/posts/daily-cap-limits'

export function dailyCapFor(platform: Platform, tier: CapTier): number {
  return DAILY_POST_CAPS[tier][platform]
}

const WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * How many posts this account published in the last 24 hours, or null when
 * the count could not be read.
 *
 * Fails open: a Firestore hiccup must not stop a post the user asked for. The
 * cap guards a shared quota, not anyone's safety, so the cost of a miss is one
 * extra post. Still reported as an exception: the likely cause is a missing
 * index, a line of ours to fix, and a silently failing query is how the cap
 * would quietly stop existing.
 */
export async function countRecentPublishes(accountId: string, now = Date.now()): Promise<number | null> {
  try {
    const snap = await adminDb
      .collection('posts')
      .where('accountId', '==', accountId)
      .where('status', '==', 'published')
      .where('publishedAt', '>=', Timestamp.fromMillis(now - WINDOW_MS))
      .count()
      .get()
    return snap.data().count
  } catch (error) {
    await reportServerError(error, 'publish.daily_cap_count')
    return null
  }
}

/**
 * The daily cap, enforced when a post is committed rather than only when it
 * publishes.
 *
 * At publish time alone, the cap let an AI schedule a burst of posts in a minute and then
 * failed the excess hours later, one by one, on X and Threads alike. The
 * model never heard about the limit, so it kept writing posts that could not
 * go out. Refused at commit, the first post over the cap comes back with a
 * code the model reads, and it stops.
 *
 * Branded rather than relying on `instanceof`: a class thrown in one Next chunk
 * and caught in another fails `instanceof` in production.
 */
export class DailyCapRefusal extends Error {
  readonly isDailyCapRefusal = true
  /** `day`: the rolling 24-hour cap. `queue`: too many posts already waiting. */
  readonly kind: 'day' | 'queue'
  /**
   * For `day`: whether the 24 hours before this post are full (`before`), or
   * this post would push a post already scheduled after it over (`after`).
   */
  readonly side: 'before' | 'after'
  /** For `day`: the earliest time this post fits, when one was found. */
  readonly nextFreeAt: Date | null
  readonly platform: string
  readonly cap: number
  readonly tier: CapTier
  readonly paidCap: number

  constructor(opts: {
    kind?: 'day' | 'queue'
    side?: 'before' | 'after'
    nextFreeAt?: Date | null
    platform: string
    cap: number
    tier: CapTier
    paidCap: number
  }) {
    super(opts.kind === 'queue' ? 'schedule_queue_full' : 'daily_cap_reached')
    this.name = 'DailyCapRefusal'
    this.kind = opts.kind ?? 'day'
    this.side = opts.side ?? 'before'
    this.nextFreeAt = opts.nextFreeAt ?? null
    this.platform = opts.platform
    this.cap = opts.cap
    this.tier = opts.tier
    this.paidCap = opts.paidCap
  }
}

/** The machine code: `daily_cap_reached` or `schedule_queue_full`. */
export function dailyCapCode(refusal: DailyCapRefusal): 'daily_cap_reached' | 'schedule_queue_full' {
  return refusal.kind === 'queue' ? 'schedule_queue_full' : 'daily_cap_reached'
}

export function isDailyCapRefusal(error: unknown): error is DailyCapRefusal {
  return !!error && typeof error === 'object' && (error as { isDailyCapRefusal?: unknown }).isDailyCapRefusal === true
}

/** `2026-10-22 05:00 UTC`: exact, and the same for a person and a model. */
function utcLabel(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`
}

/** One sentence a person can act on. Compose shows it as-is. */
export function dailyCapMessage(refusal: DailyCapRefusal): string {
  const upgrade =
    refusal.tier === 'free' && refusal.paidCap > refusal.cap
      ? refusal.kind === 'queue'
        ? ` Accounts on a paid plan can have up to ${refusal.paidCap} scheduled.`
        : ` Accounts on a paid plan can post up to ${refusal.paidCap} a day.`
      : ''
  if (refusal.kind === 'queue') {
    // "Do not retry" is for the AI as much as the person: one prd user's
    // assistant sent schedule_post nine more times after the first refusal
    // (2026-10-20), each refused the same way.
    return (
      `This ${refusal.platform} account already has ${refusal.cap} posts scheduled, the most Antwork queues for one account. ` +
      'The draft is saved. Scheduling more for this account is refused the same way until some of these publish, ' +
      `so do not retry now.${upgrade}`
    )
  }
  const why =
    refusal.side === 'after'
      ? `This ${refusal.platform} account's posts already scheduled in the 24 hours after this time are at its daily maximum of ${refusal.cap}, ` +
        'so a post here would make one of them fail when it goes out.'
      : `This ${refusal.platform} account already has ${refusal.cap} posts in the 24 hours before this time, ` +
        'the most Antwork sends to one account in a day.'
  const next = refusal.nextFreeAt
    ? ` The draft is saved. The earliest time it fits is ${utcLabel(refusal.nextFreeAt)}; ` +
      `or spread the posts out so no 24 hours holds more than ${refusal.cap}.`
    : ' The draft is saved. No time in the next two days has room, so schedule it after the posts already queued ' +
      `for this account, or spread them out so no 24 hours holds more than ${refusal.cap}.`
  return `${why}${next}${upgrade}`
}

/** Refusal body for the internal routes, which the agent service dispatches on by `error`. */
export function dailyCapRefusalPayload(refusal: DailyCapRefusal) {
  return {
    error: dailyCapCode(refusal),
    // Agents retried the same time, nightly, until told: name the field to use.
    message:
      refusal.kind === 'day' && refusal.nextFreeAt
        ? `${dailyCapMessage(refusal)} The same time again gets this same answer; schedule it at \`nextFreeAt\`.`
        : dailyCapMessage(refusal),
    platform: refusal.platform,
    dailyCap: refusal.cap,
    capTier: refusal.tier,
    ...(refusal.kind === 'day' ? { nextFreeAt: refusal.nextFreeAt?.toISOString() ?? null } : {}),
    // A machine-readable stop: nothing about this account changes until a
    // queued post publishes (queue) or the 24-hour window moves on (day).
    retryable: false,
  }
}

/**
 * Slack for publish latency. The publish-time check counts `publishedAt` in
 * the 24 hours before the moment the task runs, and a post goes out a second
 * or more after its `scheduledFor`. So a post scheduled exactly 24 hours
 * before this one is still inside this one's publish window when it fires.
 *
 * Without the slack the commit check left that post out and the publish check
 * counted it: an AI scheduling 15 X posts a day on the same hours every day
 * was accepted at schedule time and then lost one post a day at publish.
 */
export const PUBLISH_SLACK_MS = 10 * 60 * 1000

/** The span of committed posts that can count against one at `t`: [t - SPAN, t]. */
const SPAN_MS = WINDOW_MS + PUBLISH_SLACK_MS

function countIn(times: number[], from: number, to: number, skipIndex = -1): number {
  let n = 0
  for (let i = 0; i < times.length; i++) if (i !== skipIndex && times[i] >= from && times[i] <= to) n++
  return n
}

/**
 * Whether a post at `t` breaks the cap, given the account's other committed
 * post times. Pure.
 *
 * - `before`: the span before `t` already holds `cap` posts, so this one fails.
 * - `after`: a post already scheduled after `t`, which fits today, would no
 *   longer fit with this one counted in its span. A later post that is already
 *   over (older data) is not this post's doing and does not refuse it.
 */
export function dailyCapConflict(times: number[], t: number, cap: number): 'before' | 'after' | null {
  if (countIn(times, t - SPAN_MS, t) >= cap) return 'before'
  for (let i = 0; i < times.length; i++) {
    const s = times[i]
    if (s <= t || s > t + SPAN_MS) continue
    const others = countIn(times, s - SPAN_MS, s, i)
    if (others < cap && others + 1 >= cap) return 'after'
  }
  return null
}

const MINUTE_MS = 60 * 1000

/**
 * The earliest time after `from`, up to `until`, where a post breaks nothing.
 * Pure. `times` must cover [from - SPAN, until + SPAN] for the answer to hold.
 *
 * The answer only changes where a post enters or leaves a span, so those are
 * the only candidates: a minute after each post (it stops being "after"), and
 * a minute after each post leaves the span behind.
 */
export function nextFreeSlot(times: number[], from: number, until: number, cap: number): Date | null {
  const candidates = new Set<number>()
  for (const q of times) {
    candidates.add(q + MINUTE_MS)
    candidates.add(q + SPAN_MS + MINUTE_MS)
  }
  const sorted = [...candidates]
    .map((c) => Math.ceil(c / MINUTE_MS) * MINUTE_MS)
    .filter((c) => c > from && c <= until)
    .sort((a, b) => a - b)
  for (const c of sorted) if (!dailyCapConflict(times, c, cap)) return new Date(c)
  return null
}

/**
 * Committed post times on this account inside [from, to], minus `excludeId`.
 *
 * Documents, not a count: the check needs each post's time to test the posts
 * after this one. Bounded by the cap itself, since a consistent account has at
 * most `cap` posts per span. `select` keeps the payload to one field; Firestore
 * still bills one read per document. Same equality filters and range field as
 * the existing `accountId + status + workspaceId + scheduledFor` index.
 */
async function committedTimes(
  accountId: string,
  workspaceId: string,
  from: number,
  to: number,
  excludeId?: string
): Promise<number[]> {
  const snap = await adminDb
    .collection('posts')
    .where('accountId', '==', accountId)
    .where('status', 'in', ['scheduled', 'published'])
    .where('workspaceId', '==', workspaceId)
    .where('scheduledFor', '>=', Timestamp.fromMillis(from))
    .where('scheduledFor', '<=', Timestamp.fromMillis(to))
    .orderBy('scheduledFor', 'desc')
    .select('scheduledFor')
    .get()
  const times: number[] = []
  for (const doc of snap.docs) {
    if (doc.id === excludeId) continue
    const raw = doc.get('scheduledFor')
    const at: unknown = raw?.toDate?.() ?? raw
    if (at instanceof Date) times.push(at.getTime())
  }
  return times
}

/**
 * Throw `DailyCapRefusal` when a post at `deliverAt` would break this
 * account's rolling 24-hour cap: either the 24 hours before it are full, or it
 * would push a post already scheduled after it over. The refusal carries the
 * earliest time the post fits.
 *
 * Reads: the committed posts within a day either side of `deliverAt` (at most
 * about twice the cap), the owner's user document, and, when re-committing an
 * existing post, that post. A refusal reads one more day ahead to find the
 * free slot. Fails open like `countRecentPublishes`: a Firestore hiccup must
 * not stop a post.
 */
export async function assertDailyCapRoom(input: {
  postId?: string
  ownerId: string
  workspaceId: string
  accountId?: string
  platform?: string
  deliverAt: Date
}): Promise<void> {
  const { postId, ownerId, workspaceId, deliverAt } = input
  try {
    let { accountId, platform } = input
    let selfScheduled = false
    const at = deliverAt.getTime()

    if (postId) {
      const stored = (await adminDb.collection('posts').doc(postId).get()).data()
      accountId = accountId ?? (stored?.accountId as string | undefined)
      platform = platform ?? (stored?.platform as string | undefined)
      selfScheduled = stored?.status === 'scheduled'
    }
    if (!accountId || !platform || !(platform in DAILY_POST_CAPS.free)) return

    const near = await committedTimes(accountId, workspaceId, at - SPAN_MS, at + SPAN_MS, postId)

    const owner = (await adminDb.collection('users').doc(ownerId).get()).data()
    const tier = capTierFromUser(owner)
    const cap = dailyCapFor(platform as Platform, tier)
    const side = dailyCapConflict(near, at, cap)
    if (side) {
      // One more day of posts, so every candidate up to two days out is
      // checked against all the posts that could count against it.
      const until = at + 2 * WINDOW_MS
      const later = await committedTimes(accountId, workspaceId, at + SPAN_MS + 1, until + SPAN_MS, postId)
      throw new DailyCapRefusal({
        side,
        nextFreeAt: nextFreeSlot([...near, ...later], at, until, cap),
        platform,
        cap,
        tier,
        paidCap: dailyCapFor(platform as Platform, 'paid'),
      })
    }

    // The queue: posts already waiting on this account, not counting this one
    // if it is one of them. Equality filters only, on the same index.
    if (!selfScheduled) {
      const queued = await adminDb
        .collection('posts')
        .where('accountId', '==', accountId)
        .where('status', '==', 'scheduled')
        .where('workspaceId', '==', workspaceId)
        .count()
        .get()
      const queueCap = QUEUED_POST_CAPS[tier]
      if (queued.data().count >= queueCap) {
        throw new DailyCapRefusal({ kind: 'queue', platform, cap: queueCap, tier, paidCap: QUEUED_POST_CAPS.paid })
      }
    }
  } catch (error) {
    if (isDailyCapRefusal(error)) throw error
    await reportServerError(error, 'commit.daily_cap_count')
  }
}

export interface DailyCapPosition {
  limit: number
  windowHours: 24
  tier: CapTier
  /** Absent when the count could not be read: unknown, not zero. */
  publishedLast24h?: number
  /** Posts scheduled on the account for the next 24 hours. Absent when unreadable or not asked for. */
  scheduledNext24h?: number
  /**
   * `limit` minus `publishedLast24h` and `scheduledNext24h`: the room a new
   * post has, since the commit check (`assertDailyCapRoom`) counts both. A
   * floor, never more room than there is. Absent when the published count is.
   */
  remaining?: number
}

/**
 * The one daily-cap reading every surface reports: MCP `get_post_context`
 * (`post-context.ts`), `GET /api/v1/accounts/{id}` and the web's Connections
 * list and composer (`dailyCapOutlook`). Takes the tier so a caller that has
 * already read the owner does not read it again. Scheduled posts are counted
 * when `workspaceId` is given (2026-10-23: they were missing from MCP and the
 * API, so those said "5 left" where the web and the commit check said 2).
 */
export async function dailyCapForTier(
  account: { id: string; platform: string; workspaceId?: string },
  tier: CapTier,
  now = Date.now(),
): Promise<DailyCapPosition | null> {
  const limit = DAILY_POST_CAPS[tier][account.platform as Platform]
  if (!limit) return null
  const [used, scheduled] = await Promise.all([
    countRecentPublishes(account.id, now),
    account.workspaceId ? countScheduledAhead(account.id, account.workspaceId, now) : Promise.resolve(null),
  ])
  const cap: DailyCapPosition = { limit, windowHours: 24, tier }
  if (used !== null) {
    cap.publishedLast24h = used
    if (scheduled !== null) cap.scheduledNext24h = scheduled
    cap.remaining = Math.max(limit - used - (scheduled ?? 0), 0)
  }
  return cap
}

/**
 * An account's daily cap and what is left of it, as MCP `get_post_context`
 * reports it (`dailyPostCap`): the same figures and the same count the cap is
 * enforced with. Null for a platform with no cap. An unreadable owner reads
 * as free, the lower number, so it never overstates what is allowed.
 */
export async function dailyCapPosition(
  account: { id: string; platform: string; workspaceId?: string },
  ownerId: string,
  now = Date.now(),
): Promise<DailyCapPosition | null> {
  let owner: Record<string, unknown> | undefined
  try {
    owner = (await adminDb.collection('users').doc(ownerId).get()).data()
  } catch {
    // error-reporting: log-only — the free cap is the safe reading.
    owner = undefined
  }
  return dailyCapForTier(account, capTierFromUser(owner), now)
}

/**
 * Posts already scheduled on this account for the next 24 hours, or null when
 * the count could not be read. Same index as `committedTimes`. Fails open like
 * `countRecentPublishes`.
 */
export async function countScheduledAhead(
  accountId: string,
  workspaceId: string,
  now = Date.now(),
): Promise<number | null> {
  try {
    const snap = await adminDb
      .collection('posts')
      .where('accountId', '==', accountId)
      .where('status', '==', 'scheduled')
      .where('workspaceId', '==', workspaceId)
      .where('scheduledFor', '>=', Timestamp.fromMillis(now))
      .where('scheduledFor', '<=', Timestamp.fromMillis(now + WINDOW_MS))
      // The deployed composite index is scheduledFor DESC (committedTimes'
      // shape); without this order the range asks for an ascending one that
      // does not exist, and prd answered FAILED_PRECONDITION (2026-10-23).
      .orderBy('scheduledFor', 'desc')
      .count()
      .get()
    return snap.data().count
  } catch (error) {
    await reportServerError(error, 'commit.daily_cap_scheduled_count')
    return null
  }
}

export interface DailyCapOutlook extends DailyCapPosition {
  /** The same figure as `remaining`, under the name the web view reads. */
  leftNext24h?: number
}

/**
 * What the web shows next to an account ("N of M posts left in the next
 * 24h"): `dailyCapPosition` with the account's scheduled posts counted, the
 * same reading MCP and the API report.
 */
export async function dailyCapOutlook(
  account: { id: string; platform: string; workspaceId: string },
  ownerId: string,
  now = Date.now(),
): Promise<DailyCapOutlook | null> {
  const position = await dailyCapPosition(account, ownerId, now)
  if (!position) return null
  return position.scheduledNext24h !== undefined && position.remaining !== undefined
    ? { ...position, leftNext24h: position.remaining }
    : position
}
