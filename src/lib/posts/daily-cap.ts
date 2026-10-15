import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { reportServerError } from '@/lib/server-error-reporting'
import type { SocialAccount } from '@/types/database'
import { DAILY_POST_CAPS, type CapTier } from '@/lib/posts/daily-cap-limits'

type Platform = SocialAccount['platform']

// The figures live in an import-free module so public pages can render them.
export { DAILY_POST_CAPS, type CapTier } from '@/lib/posts/daily-cap-limits'

export function dailyCapFor(platform: Platform, tier: CapTier): number {
  return DAILY_POST_CAPS[tier][platform]
}

/**
 * The owner's tier, from the user document.
 *
 * Paid means an account subscription exists (`accountSubscriptionId`) or the
 * allowance is unlimited (a comp). Not a live Stripe check: this runs on every
 * publish, and a cancelled subscription keeping the higher cap for a while is
 * an acceptable miss. An unreadable document reads as free.
 */
export function capTierFromUser(user: Record<string, unknown> | undefined): CapTier {
  if (!user) return 'free'
  if (typeof user.accountSubscriptionId === 'string' && user.accountSubscriptionId) return 'paid'
  if (normalizeAccountAllowance(user.accountAllowance) === null) return 'paid'
  return 'free'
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
 * Counts the account's committed posts in the 24 hours before this one's
 * delivery time. That is exactly the publish-time window when posts are
 * scheduled in time order, which is how batches arrive. A post slotted in
 * before posts already scheduled can still push a later one over, and the
 * publish-time check stays as the backstop for that.
 *
 * Branded rather than relying on `instanceof`: a class thrown in one Next chunk
 * and caught in another fails `instanceof` in production.
 */
export class DailyCapRefusal extends Error {
  readonly isDailyCapRefusal = true
  /** `day`: the rolling 24-hour cap. `queue`: too many posts already waiting. */
  readonly kind: 'day' | 'queue'
  readonly platform: string
  readonly cap: number
  readonly tier: CapTier
  readonly paidCap: number

  constructor(opts: { kind?: 'day' | 'queue'; platform: string; cap: number; tier: CapTier; paidCap: number }) {
    super(opts.kind === 'queue' ? 'schedule_queue_full' : 'daily_cap_reached')
    this.name = 'DailyCapRefusal'
    this.kind = opts.kind ?? 'day'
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

/**
 * Most posts one account may have waiting at `scheduled` at once, like
 * Buffer's per-channel queue (10 on its free plan). Ours is generous: it stops
 * a runaway agent, not a busy calendar. An agent can queue hundreds of posts in one burst,
 * every one of them past its cap.
 */
export const QUEUED_POST_CAPS: Record<CapTier, number> = { free: 100, paid: 1000 }

export function isDailyCapRefusal(error: unknown): error is DailyCapRefusal {
  return !!error && typeof error === 'object' && (error as { isDailyCapRefusal?: unknown }).isDailyCapRefusal === true
}

/** One sentence a person can act on. Compose shows it as-is. */
export function dailyCapMessage(refusal: DailyCapRefusal): string {
  if (refusal.kind === 'queue') {
    return (
      `This ${refusal.platform} account already has ${refusal.cap} posts scheduled, the most Antwork queues for one account. ` +
      'The draft is saved; schedule more once some of these have published.'
    )
  }
  const upgrade =
    refusal.tier === 'free' && refusal.paidCap > refusal.cap
      ? ` Accounts on a paid plan can post up to ${refusal.paidCap} a day.`
      : ''
  return (
    `This ${refusal.platform} account already has ${refusal.cap} posts in the 24 hours before this one, ` +
    `the most Antwork sends to one account in a day. The draft is saved; schedule it at least a few hours later.${upgrade}`
  )
}

/** Refusal body for the internal routes, which the agent service dispatches on by `error`. */
export function dailyCapRefusalPayload(refusal: DailyCapRefusal) {
  return {
    error: dailyCapCode(refusal),
    message: dailyCapMessage(refusal),
    platform: refusal.platform,
    dailyCap: refusal.cap,
    capTier: refusal.tier,
  }
}

/**
 * Throw `DailyCapRefusal` when this account's 24 hours before `deliverAt`
 * already hold the cap.
 *
 * One count aggregation on the existing `accountId + status + workspaceId +
 * scheduledFor` index, plus the owner's user document for the tier and, when
 * re-committing an existing post, that post. Fails open like
 * `countRecentPublishes`: a Firestore hiccup must not stop a post.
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
    let selfInWindow = false
    let selfScheduled = false
    const windowStart = deliverAt.getTime() - WINDOW_MS

    if (postId) {
      const stored = (await adminDb.collection('posts').doc(postId).get()).data()
      accountId = accountId ?? (stored?.accountId as string | undefined)
      platform = platform ?? (stored?.platform as string | undefined)
      const at = stored?.scheduledFor?.toDate?.() ?? stored?.scheduledFor
      selfScheduled = stored?.status === 'scheduled'
      selfInWindow =
        (stored?.status === 'scheduled' || stored?.status === 'published') &&
        at instanceof Date &&
        at.getTime() > windowStart &&
        at.getTime() <= deliverAt.getTime()
    }
    if (!accountId || !platform || !(platform in DAILY_POST_CAPS.free)) return

    const snap = await adminDb
      .collection('posts')
      .where('accountId', '==', accountId)
      .where('status', 'in', ['scheduled', 'published'])
      .where('workspaceId', '==', workspaceId)
      .where('scheduledFor', '>', Timestamp.fromMillis(windowStart))
      .where('scheduledFor', '<=', Timestamp.fromDate(deliverAt))
      .orderBy('scheduledFor', 'desc')
      .count()
      .get()
    const others = snap.data().count - (selfInWindow ? 1 : 0)

    const owner = (await adminDb.collection('users').doc(ownerId).get()).data()
    const tier = capTierFromUser(owner)
    const cap = dailyCapFor(platform as Platform, tier)
    if (others >= cap) {
      throw new DailyCapRefusal({ platform, cap, tier, paidCap: dailyCapFor(platform as Platform, 'paid') })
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
