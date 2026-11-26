import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { reportServerError } from '@/lib/server-error-reporting'
import type { SocialAccount } from '@/types/database'
import { DAILY_POST_CAPS, LOWERED_DAILY_CAPS, QUEUED_POST_CAPS, capTierFromUser, type CapTier } from '@/lib/posts/daily-cap-limits'
import { CADENCE_HINT, ownLimitHint, parsePostingSettings, slotInstants, type PostingSettings, type PostingSlot } from '@/lib/posts/posting-settings'
import { limitReply } from '@/lib/billing/limit-reply'
import { GUARDED_PLATFORMS, MIN_GAP_MS } from '@/lib/posts/posting-guards'

type Platform = SocialAccount['platform']

// The figures live in an import-free module so public pages can render them.
export { DAILY_POST_CAPS, QUEUED_POST_CAPS, capTierFromUser, type CapTier } from '@/lib/posts/daily-cap-limits'

export function dailyCapFor(platform: Platform, tier: CapTier): number {
  return DAILY_POST_CAPS[tier][platform]
}

/**
 * The cap a post publishes under: today's, unless the post was created before
 * that cap was lowered (`LOWERED_DAILY_CAPS`), when the higher one it was
 * scheduled under still holds. `createdAtMs` null means unknown: today's cap.
 */
export function dailyCapForPost(platform: Platform, tier: CapTier, createdAtMs: number | null): number {
  const current = dailyCapFor(platform, tier)
  if (createdAtMs === null) return current
  const lowered = LOWERED_DAILY_CAPS.find(
    (c) => c.platform === platform && c.tier === tier && createdAtMs < c.loweredAt,
  )
  return lowered ? Math.max(current, lowered.previous) : current
}

export const WINDOW_MS = 24 * 60 * 60 * 1000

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
  /**
   * `day`: the platform's rolling 24-hour cap. `queue`: too many posts already
   * waiting. `account`: a limit the account's owner set (`posting` on the
   * account: `maxPostsPerDay` or `minGapMinutes`).
   */
  readonly kind: 'day' | 'queue' | 'account'
  /** For `account`: the first of the owner's limits this post breaks (`per_day` before `min_gap`). */
  readonly reason: 'per_day' | 'min_gap' | null
  /**
   * For `account`: every one of the owner's limits this post breaks, so the
   * refusal names them all and the user is asked once (#3482). Empty otherwise.
   */
  readonly reasons: readonly ('per_day' | 'min_gap')[]
  /** For `account` / `min_gap`: the gap the owner set. */
  readonly minGapMinutes: number | null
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
    kind?: 'day' | 'queue' | 'account'
    reason?: 'per_day' | 'min_gap'
    /** For `account`, when more than one limit is broken; defaults to `[reason]`. */
    reasons?: readonly ('per_day' | 'min_gap')[]
    minGapMinutes?: number
    side?: 'before' | 'after'
    nextFreeAt?: Date | null
    platform: string
    cap: number
    tier: CapTier
    paidCap: number
  }) {
    super(opts.kind === 'queue' ? 'schedule_queue_full' : opts.kind === 'account' ? 'account_limit_reached' : 'daily_cap_reached')
    this.name = 'DailyCapRefusal'
    this.kind = opts.kind ?? 'day'
    const reasons = opts.kind === 'account' ? (opts.reasons?.length ? opts.reasons : [opts.reason ?? 'per_day']) : []
    this.reasons = (['per_day', 'min_gap'] as const).filter((r) => reasons.includes(r))
    this.reason = this.reasons[0] ?? null
    this.minGapMinutes = opts.minGapMinutes ?? null
    this.side = opts.side ?? 'before'
    this.nextFreeAt = opts.nextFreeAt ?? null
    this.platform = opts.platform
    this.cap = opts.cap
    this.tier = opts.tier
    this.paidCap = opts.paidCap
  }
}

/** The machine code: `daily_cap_reached`, `schedule_queue_full` or `account_limit_reached`. */
export function dailyCapCode(refusal: DailyCapRefusal): 'daily_cap_reached' | 'schedule_queue_full' | 'account_limit_reached' {
  return refusal.kind === 'queue' ? 'schedule_queue_full' : refusal.kind === 'account' ? 'account_limit_reached' : 'daily_cap_reached'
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
  if (refusal.kind === 'account') {
    const perDay = `a limit of ${refusal.cap} posts in any 24 hours, and that is reached around this time`
    const minGap = `at least ${refusal.minGapMinutes} minutes between its posts, and another post is closer than that to this time`
    const both = refusal.reasons.length > 1
    const rule = both
      ? `This ${refusal.platform} account's owner set two limits this post breaks: ${perDay}; and ${minGap}.`
      : `This ${refusal.platform} account's owner set ${refusal.reason === 'min_gap' ? minGap : perDay}.`
    const next = refusal.nextFreeAt
      ? ` The draft is saved. The earliest time it fits is ${utcLabel(refusal.nextFreeAt)}.`
      : ' The draft is saved. No time in the next two days fits; schedule it after the posts already queued.'
    const whose = both
      ? " Both limits are the user's own settings for this account (`posting`), not the platform's, and each can be raised or removed in the account's posting schedule."
      : " The limit is the user's own setting for this account (`posting`), not the platform's, and can be raised or removed in the account's posting schedule."
    return `${rule}${next}${whose}`
  }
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

/**
 * For a Free account at the platform's daily cap: the upgrade the AI offers
 * next to the next free time. Only `day`: a full queue clears on its own and
 * an owner's own limit is not a plan's.
 */
function dailyCapUpgrade(refusal: DailyCapRefusal, workspaceId?: string | null) {
  if (refusal.kind !== 'day' || refusal.tier !== 'free' || !(refusal.paidCap > refusal.cap)) return null
  const reply = limitReply('daily_cap', {
    limit: refusal.cap,
    paidLimit: refusal.paidCap,
    platform: PLATFORM_LABEL[refusal.platform] ?? refusal.platform,
    nextFreeLabel: refusal.nextFreeAt ? utcLabel(refusal.nextFreeAt) : undefined,
    workspaceId,
  })
  return { userMessage: reply.userMessage, upgradeUrl: reply.upgradeUrl, instruction: reply.instruction }
}

const PLATFORM_LABEL: Record<string, string> = { x: 'X', threads: 'Threads', instagram: 'Instagram', linkedin: 'LinkedIn', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', bluesky: 'Bluesky', pinterest: 'Pinterest', mastodon: 'Mastodon' }

/** Refusal body for the internal routes, which the agent service dispatches on by `error`. */
export function dailyCapRefusalPayload(refusal: DailyCapRefusal, workspaceId?: string | null) {
  const upgrade = dailyCapUpgrade(refusal, workspaceId)
  return {
    error: dailyCapCode(refusal),
    ...(upgrade ? { userMessage: upgrade.userMessage, upgradeUrl: upgrade.upgradeUrl } : {}),
    // Agents retried the same time, nightly, until told: name the field to use.
    // And name the post: one prd agent (2026-11-01) answered every refusal by
    // creating the post again, leaving a duplicate draft each time.
    message: upgrade
      ? `${upgrade.instruction} ${dailyCapMessage(refusal)}`
      : refusal.kind !== 'queue' && refusal.nextFreeAt
        ? `${dailyCapMessage(refusal)} The same time again gets this same answer; schedule this same post at \`nextFreeAt\`. ` +
          'Do not create the post again: that leaves a duplicate draft.' +
          (refusal.kind === 'account' ? ` ${ownLimitHint(refusal.reasons)}` : '')
        : refusal.kind === 'account'
          ? `${dailyCapMessage(refusal)} ${ownLimitHint(refusal.reasons)}`
          : dailyCapMessage(refusal),
    platform: refusal.platform,
    dailyCap: refusal.cap,
    capTier: refusal.tier,
    ...(refusal.kind !== 'queue' ? { nextFreeAt: refusal.nextFreeAt?.toISOString() ?? null } : {}),
    ...(refusal.kind === 'account'
      ? { reason: refusal.reason, reasons: refusal.reasons, ...(refusal.minGapMinutes ? { minGapMinutes: refusal.minGapMinutes } : {}) }
      : {}),
    cadenceHint: refusal.kind === 'account' ? ownLimitHint(refusal.reasons) : CADENCE_HINT,
    // A machine-readable stop: nothing about this account changes until a
    // queued post publishes (queue) or the 24-hour window moves on (day).
    retryable: false,
  }
}

/**
 * For a draft that only proposes `at`: the refusal `schedule_post` would give
 * at that time, or null when it fits. Never throws (`assertDailyCapRoom`
 * fails open on a read error).
 *
 * Drafts do not count against the cap, so without this a model proposing a
 * month of times learnt about a full day one post at a time, at schedule_post,
 * and in prd (2026-11-01) answered each refusal by creating the post again,
 * leaving a duplicate draft behind every time.
 */
export async function proposedTimeConflict(input: {
  ownerId: string
  workspaceId: string
  accountId: string
  platform: string
  at: Date
}): Promise<Record<string, unknown> | null> {
  try {
    await assertDailyCapRoom({ ...input, deliverAt: input.at })
    return null
  } catch (error) {
    // error-reporting: log-only — a refusal is the answer; anything else was reported by assertDailyCapRoom.
    if (!isDailyCapRefusal(error)) return null
    const payload = dailyCapRefusalPayload(error)
    return {
      code: payload.error,
      message: `schedule_post at this proposed time would be refused: ${payload.message}`,
      ...('nextFreeAt' in payload ? { nextFreeAt: payload.nextFreeAt } : {}),
    }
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
export const SPAN_MS = WINDOW_MS + PUBLISH_SLACK_MS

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

/** Whether another committed post is within `gapMs` of `t` (either side). Pure. */
export function gapConflict(times: number[], t: number, gapMs: number): boolean {
  if (gapMs <= 0) return false
  return times.some((q) => Math.abs(q - t) < gapMs)
}

/**
 * The earliest time after `from`, up to `until`, where a post breaks nothing:
 * the cap and, when given, a minimum gap to every other post. Pure. `times`
 * must cover [from - SPAN, until + SPAN] for the answer to hold.
 *
 * The answer only changes where a post enters or leaves a span or a gap, so
 * those are the only candidates: a minute after each post (it stops being
 * "after"), a minute after each post leaves the span behind, and the end of
 * each post's gap.
 */
export function nextFreeSlot(times: number[], from: number, until: number, cap: number, gapMs = 0): Date | null {
  const candidates = new Set<number>()
  for (const q of times) {
    candidates.add(q + MINUTE_MS)
    candidates.add(q + SPAN_MS + MINUTE_MS)
    if (gapMs > 0) candidates.add(q + gapMs)
  }
  const sorted = [...candidates]
    .map((c) => Math.ceil(c / MINUTE_MS) * MINUTE_MS)
    .filter((c) => c > from && c <= until)
    .sort((a, b) => a - b)
  for (const c of sorted) if (!dailyCapConflict(times, c, cap) && !gapConflict(times, c, gapMs)) return new Date(c)
  return null
}

/**
 * The owner's `posting` settings on an account, or null. A failed read is
 * null too: the platform cap still applies, so a hiccup never lets more
 * through than the platform allows.
 */
export async function readPostingSettings(accountId: string): Promise<PostingSettings | null> {
  try {
    const doc = await adminDb.collection('social_accounts').doc(accountId).get()
    return parsePostingSettings(doc.get('posting'))
  } catch (error) {
    // error-reporting: log-only — the platform cap still applies without the owner's limit.
    console.warn('[daily-cap] posting settings read failed', error instanceof Error ? error.message : error)
    return null
  }
}

/** The cap a post on this account is held to: the platform's, or the owner's lower one. */
function effectiveCap(platformCap: number, posting: PostingSettings | null): { cap: number; byOwner: boolean } {
  const own = posting?.maxPostsPerDay
  return own && own < platformCap ? { cap: own, byOwner: true } : { cap: platformCap, byOwner: false }
}

/** One account's cap rules: the plan's platform cap for the owner's tier, and the owner's own limits. */
export interface CapRules {
  platform: string
  tier: CapTier
  posting: PostingSettings | null
}

/** Which cap rules a post breaks (`capRuleBroken`). */
export interface CapRuleBroken {
  platformSide: 'before' | 'after' | null
  ownSide: 'before' | 'after' | null
  gapHit: boolean
}

/**
 * Which cap rules a post at `at` breaks against the account's other committed
 * post times, or null. Pure: `assertDailyCapRoom` reads the times from
 * Firestore, the batch preflight (`batch-layout.ts`) passes a batch's final
 * layout.
 */
export function capRuleBroken(times: number[], at: number, rules: CapRules, units = 1): CapRuleBroken | null {
  const platformCap = dailyCapFor(rules.platform as Platform, rules.tier)
  const { cap, byOwner } = effectiveCap(platformCap, rules.posting)
  const gapMs = (rules.posting?.minGapMinutes ?? 0) * MINUTE_MS
  // An X thread chain is `units` posts at one time: it fills that many cap
  // slots, and is one post for the gap.
  const counted = units > 1 ? [...times, ...Array<number>(units - 1).fill(at)] : times
  const platformSide = dailyCapConflict(counted, at, platformCap)
  const ownSide = byOwner ? dailyCapConflict(counted, at, cap) : null
  const gapHit = gapConflict(times, at, gapMs)
  return platformSide || ownSide || gapHit ? { platformSide, ownSide, gapHit } : null
}

/**
 * The refusal for what `capRuleBroken` found. Its `nextFreeAt` is the first
 * time that passes every rule, the owner's too; `times` must cover two days
 * past `at` plus a span for it to hold.
 */
export function capRefusal(broken: CapRuleBroken, times: number[], at: number, rules: CapRules, units = 1): DailyCapRefusal {
  const { platform, tier, posting } = rules
  const platformCap = dailyCapFor(platform as Platform, tier)
  const { cap } = effectiveCap(platformCap, posting)
  const gapMs = (posting?.minGapMinutes ?? 0) * MINUTE_MS
  // A slot with room for every post of a chain.
  const nextFreeAt = nextFreeSlot(times, at, at + 2 * WINDOW_MS, Math.max(1, cap - (units - 1)), gapMs)
  const paidCap = dailyCapFor(platform as Platform, 'paid')
  if (broken.platformSide) {
    return new DailyCapRefusal({ side: broken.platformSide, nextFreeAt, platform, cap: platformCap, tier, paidCap })
  }
  return new DailyCapRefusal({
    kind: 'account',
    // Every owner limit this post breaks, not only the first (#3482).
    reasons: [...(broken.ownSide ? (['per_day'] as const) : []), ...(broken.gapHit ? (['min_gap'] as const) : [])],
    ...(gapMs ? { minGapMinutes: posting?.minGapMinutes } : {}),
    side: broken.ownSide ?? 'before',
    nextFreeAt,
    platform,
    cap,
    tier,
    paidCap,
  })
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
export async function committedTimes(
  accountId: string,
  workspaceId: string,
  from: number,
  to: number,
  excludeId?: string | ReadonlySet<string>
): Promise<number[]> {
  const snap = await adminDb
    .collection('posts')
    .where('accountId', '==', accountId)
    .where('status', 'in', ['scheduled', 'published'])
    .where('workspaceId', '==', workspaceId)
    .where('scheduledFor', '>=', Timestamp.fromMillis(from))
    .where('scheduledFor', '<=', Timestamp.fromMillis(to))
    .orderBy('scheduledFor', 'desc')
    .select('scheduledFor', 'xThreadReplies')
    .get()
  const times: number[] = []
  for (const doc of snap.docs) {
    if (typeof excludeId === 'string' ? doc.id === excludeId : excludeId?.has(doc.id)) continue
    const raw = doc.get('scheduledFor')
    const at: unknown = raw?.toDate?.() ?? raw
    if (!(at instanceof Date)) continue
    // An X thread chain counts once per post it publishes (#2722).
    const posts = 1 + Math.max(0, Number(doc.get('xThreadReplies')) || 0)
    for (let i = 0; i < posts; i++) times.push(at.getTime())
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
  /** The account's `posting` settings when the caller has them; read otherwise. */
  posting?: PostingSettings | null
  /**
   * Posts of the same batch that move after this one: left out of the count at
   * their current times, as `assertPostingAllowed` leaves them out of the gap
   * check. Each counts at its new time on its own turn.
   */
  movingPostIds?: readonly string[]
  /** X posts this post is: a thread chain's length. Default 1. */
  units?: number
}): Promise<void> {
  const { postId, ownerId, workspaceId, deliverAt } = input
  const units = Math.max(1, input.units ?? 1)
  const exclude = new Set([...(input.movingPostIds ?? []), ...(postId ? [postId] : [])])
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

    const [near, posting] = await Promise.all([
      committedTimes(accountId, workspaceId, at - SPAN_MS, at + SPAN_MS, exclude),
      input.posting !== undefined ? Promise.resolve(input.posting) : readPostingSettings(accountId),
    ])

    const owner = (await adminDb.collection('users').doc(ownerId).get()).data()
    const rules: CapRules = { platform, tier: capTierFromUser(owner), posting }
    const broken = capRuleBroken(near, at, rules, units)
    if (broken) {
      // One more day of posts, so every candidate up to two days out is
      // checked against all the posts that could count against it.
      const later = await committedTimes(accountId, workspaceId, at + SPAN_MS + 1, at + 2 * WINDOW_MS + SPAN_MS, exclude)
      throw capRefusal(broken, [...near, ...later], at, rules, units)
    }
    const tier = rules.tier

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

/** Whose limit binds: the plan's platform cap, or the owner's own lower `maxPostsPerDay`. */
export type LimitSource = 'plan' | 'owner'

export interface DailyCapPosition {
  /** The cap that binds: the platform's, or the owner's lower `maxPostsPerDay`. */
  limit: number
  /** Which of the two `limit` is. Always set by `dailyCapForTier`. */
  limitSource?: LimitSource
  windowHours: 24
  tier: CapTier
  /** The platform's maximum on this plan, when the owner set a lower one. */
  platformLimit?: number
  /** Present when the owner set their own daily maximum on this account. */
  accountLimit?: number
  /** Present when the owner set a minimum gap between this account's posts. */
  minGapMinutes?: number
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
  account: { id: string; platform: string; workspaceId?: string; posting?: PostingSettings | null },
  tier: CapTier,
  now = Date.now(),
): Promise<DailyCapPosition | null> {
  const platformLimit = DAILY_POST_CAPS[tier][account.platform as Platform]
  if (!platformLimit) return null
  const [used, scheduled, posting] = await Promise.all([
    countRecentPublishes(account.id, now),
    account.workspaceId ? countScheduledAhead(account.id, account.workspaceId, now) : Promise.resolve(null),
    account.posting !== undefined ? Promise.resolve(account.posting) : readPostingSettings(account.id),
  ])
  const { cap: limit, byOwner } = effectiveCap(platformLimit, posting)
  const cap: DailyCapPosition = { limit, limitSource: byOwner ? 'owner' : 'plan', windowHours: 24, tier }
  if (byOwner) {
    cap.platformLimit = platformLimit
    cap.accountLimit = limit
  }
  if (posting?.minGapMinutes) cap.minGapMinutes = posting.minGapMinutes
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
  account: { id: string; platform: string; workspaceId?: string; posting?: PostingSettings | null },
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

export interface PostingCapacity {
  /** How many more posts this account takes in the rolling 24 hours: `dailyPostCap.remaining`. */
  postsLeftToday: number
  /** The earliest time a new post fits the cap and the minimum gaps (ISO), or null when nothing fits in the next two days. */
  nextFreeAt: string | null
  /**
   * Whose limit `postsLeftToday` counts down: `owner` when the account's own
   * `maxPostsPerDay` is under the plan's cap, so an automation need not count
   * its own daily maximum before each post: Antwork already holds it.
   */
  limitSource: LimitSource
}

/** How far ahead a full account's next free time is looked for. */
const CAPACITY_HORIZON_MS = 2 * WINDOW_MS
/** How far ahead an account with room is read for posts that hold its gap. */
const GAP_READ_AHEAD_MS = 6 * 60 * 60 * 1000

/**
 * What an agent posting on its own asks before each post: how many more go
 * out today, and from when, so it need not list the account's recent posts
 * to count the day's quota itself.
 *
 * Reads only what the answer needs. Room left and no gap rule (the owner's
 * `minGapMinutes`, or X/Threads' `MIN_GAP_MS`): now, no read. Room and a gap:
 * the account's committed posts over the next few hours. No room: the posts
 * the cap counts over the next two days, the read a refusal makes
 * (`soonestFreeTime`), so the agent schedules once instead of being refused.
 * Fails soft to null: this only adds a hint.
 */
export async function postingCapacity(input: {
  accountId: string
  workspaceId: string
  platform: string
  tier: CapTier
  posting: PostingSettings | null
  remaining: number
  now?: number
}): Promise<PostingCapacity | null> {
  const now = input.now ?? Date.now()
  const start = Math.ceil(now / MINUTE_MS) * MINUTE_MS
  const gapMs = Math.max((input.posting?.minGapMinutes ?? 0) * MINUTE_MS, GUARDED_PLATFORMS.has(input.platform) ? MIN_GAP_MS : 0)
  const postsLeftToday = Math.max(input.remaining, 0)
  const platformCap = (DAILY_POST_CAPS[input.tier] as Record<string, number>)[input.platform] ?? Infinity
  const { cap, byOwner } = effectiveCap(platformCap, input.posting)
  const limitSource: LimitSource = byOwner ? 'owner' : 'plan'
  try {
    if (postsLeftToday > 0) {
      if (gapMs <= 0) return { postsLeftToday, nextFreeAt: new Date(start).toISOString(), limitSource }
      const times = await committedTimes(input.accountId, input.workspaceId, start - gapMs, start + GAP_READ_AHEAD_MS)
      let t = start
      for (let moved = true; moved; ) {
        moved = false
        for (const q of times) {
          if (Math.abs(q - t) < gapMs) {
            t = Math.ceil((q + gapMs) / MINUTE_MS) * MINUTE_MS
            moved = true
          }
        }
      }
      return { postsLeftToday, nextFreeAt: new Date(t).toISOString(), limitSource }
    }
    const until = start + CAPACITY_HORIZON_MS
    const times = await committedTimes(input.accountId, input.workspaceId, start - SPAN_MS, until + SPAN_MS)
    const finite = Number.isFinite(cap) ? cap : Number.MAX_SAFE_INTEGER
    const fits = !dailyCapConflict(times, start, finite) && !gapConflict(times, start, gapMs)
    const next = fits ? new Date(start) : nextFreeSlot(times, start, until, finite, gapMs)
    return { postsLeftToday, nextFreeAt: next ? next.toISOString() : null, limitSource }
  } catch (error) {
    // error-reporting: log-only — a hint beside the cap; the cap reading stands without it.
    console.warn('[daily-cap] posting capacity unreadable', error instanceof Error ? error.message : error)
    return null
  }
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
  account: { id: string; platform: string; workspaceId: string; posting?: PostingSettings | null },
  ownerId: string,
  now = Date.now(),
): Promise<DailyCapOutlook | null> {
  const position = await dailyCapPosition(account, ownerId, now)
  if (!position) return null
  return position.scheduledNext24h !== undefined && position.remaining !== undefined
    ? { ...position, leftNext24h: position.remaining }
    : position
}

/**
 * The earliest time from a minute from now, up to two days out, that this
 * account's cap and minimum gap allow, or null when none does (or the read
 * failed: this only adds a hint).
 */
async function soonestFreeTime(input: {
  accountId: string
  workspaceId: string
  platform: string
  ownerId: string
  posting: PostingSettings | null | undefined
  excludeId?: string
  now: number
}): Promise<Date | null> {
  try {
    const from = input.now + MINUTE_MS
    const until = from + 2 * WINDOW_MS
    const owner = (await adminDb.collection('users').doc(input.ownerId).get()).data()
    const platformCap = (DAILY_POST_CAPS[capTierFromUser(owner)] as Record<string, number>)[input.platform] ?? Infinity
    const { cap } = effectiveCap(platformCap, input.posting ?? null)
    const gapMs = (input.posting?.minGapMinutes ?? 0) * MINUTE_MS
    const times = await committedTimes(input.accountId, input.workspaceId, from - SPAN_MS, until + SPAN_MS, input.excludeId)
    const fits = (t: number) => !(Number.isFinite(cap) && dailyCapConflict(times, t, cap)) && !gapConflict(times, t, gapMs)
    const start = Math.ceil(from / MINUTE_MS) * MINUTE_MS
    if (fits(start)) return new Date(start)
    return nextFreeSlot(times, from, until, Number.isFinite(cap) ? cap : Number.MAX_SAFE_INTEGER, gapMs)
  } catch (error) {
    // error-reporting: log-only — a hint on a refusal; the refusal stands without it.
    console.warn('[daily-cap] soonest free time unreadable', error)
    return null
  }
}

/**
 * The account's posting slots over the next `days`, as an agent filling a
 * queue needs them: how many there are, how many are already taken, how many
 * more posts fit (each filled in turn, so the cap and gap count the ones
 * before it, exactly as successive `next_slot` schedules would), and the
 * first few free ones. Null without slots.
 *
 * Without it, an autonomous client filling a queue makes one schedule call
 * per post, finding each free slot by trying it; with this, it is one schedule_post(post_ids, scheduled_for="next_slot").
 */
export interface QueueStatus {
  days: number
  timezone: string
  slots: number
  taken: number
  /** How many more posts the slots take, after the cap and minimum gap. */
  free: number
  /** The first free slots, ISO, in order. */
  nextFree: string[]
}

export async function queueStatus(input: {
  accountId: string
  workspaceId: string
  platform: string
  tier: CapTier
  posting: PostingSettings | null
  workspaceTimeZone?: string | null
  days?: number
  now?: number
}): Promise<QueueStatus | null> {
  const posting = input.posting
  if (!posting?.slots?.length) return null
  const days = input.days ?? 7
  const now = input.now ?? Date.now()
  const timezone = posting.timezone ?? input.workspaceTimeZone ?? 'UTC'
  const from = now + MINUTE_MS
  const until = now + days * WINDOW_MS
  const candidates = slotInstants(posting.slots, timezone, from, until)
  const platformCap = (DAILY_POST_CAPS[input.tier] as Record<string, number>)[input.platform] ?? Infinity
  const { cap } = effectiveCap(platformCap, posting)
  const gapMs = (posting.minGapMinutes ?? 0) * MINUTE_MS
  const times = candidates.length
    ? await committedTimes(input.accountId, input.workspaceId, from - SPAN_MS, until + SPAN_MS)
    : []
  let taken = 0
  const free: number[] = []
  for (const c of candidates) {
    if (times.some((q) => Math.abs(q - c.at) < MINUTE_MS)) {
      taken++
      continue
    }
    if (Number.isFinite(cap) && dailyCapConflict(times, c.at, cap)) continue
    if (gapConflict(times, c.at, gapMs)) continue
    free.push(c.at)
    times.push(c.at)
  }
  return {
    days,
    timezone,
    slots: candidates.length,
    taken,
    free: free.length,
    nextFree: free.slice(0, 5).map((t) => new Date(t).toISOString()),
  }
}

export type NextSlotOutcome =
  | { ok: true; at: Date; slot: PostingSlot; timezone: string }
  | { ok: false; code: 'no_posting_slots' | 'no_free_slot'; message: string; soonestAt?: string }

/**
 * The next weekly posting slot on this account that passes every rule: not
 * already taken by a committed post, inside the platform cap, the owner's
 * daily maximum and minimum gap, and the scheduling horizon. Slots are in the
 * account's `posting.timezone`, else the workspace's, else UTC.
 *
 * Reads the account (unless given), its committed posts over the horizon and
 * the owner. A post being rescheduled (`excludeId`) does not block its own slot.
 */
export async function findNextPostingSlot(input: {
  accountId: string
  workspaceId: string
  platform: string
  ownerId: string
  horizonMs: number
  workspaceTimeZone?: string | null
  posting?: PostingSettings | null
  excludeId?: string
  now?: number
}): Promise<NextSlotOutcome> {
  const now = input.now ?? Date.now()
  const posting = input.posting !== undefined ? input.posting : await readPostingSettings(input.accountId)
  if (!posting?.slots?.length) {
    // "Next available slot" usually means "as soon as the cap allows" (prd,
    // 2026-10-31: three tries in ten seconds after a full day). Name that time,
    // so an explicit schedule is one call.
    const soonest = await soonestFreeTime({ ...input, posting, now })
    return {
      ok: false,
      code: 'no_posting_slots',
      message:
        'This account has no posting slots, so there is no next slot to schedule into. The draft is saved. ' +
        'Slots are set per account: on the web under Connections (the account\'s posting schedule), through ' +
        'update_workspace(account_posting={...}) or PATCH /api/v1/accounts/{id} with `posting.slots`. ' +
        (soonest
          ? `Or schedule it at an explicit time: the soonest this account's daily limits allow is ${utcLabel(soonest)} (\`soonestAt\`).`
          : 'Or schedule it at an explicit time.'),
      ...(soonest ? { soonestAt: soonest.toISOString() } : {}),
    }
  }
  const timezone = posting.timezone ?? input.workspaceTimeZone ?? 'UTC'
  const from = now + MINUTE_MS
  const until = now + input.horizonMs
  const candidates = slotInstants(posting.slots, timezone, from, until)
  const owner = (await adminDb.collection('users').doc(input.ownerId).get()).data()
  const tier = capTierFromUser(owner)
  const platformCap = (DAILY_POST_CAPS[tier] as Record<string, number>)[input.platform] ?? Infinity
  const { cap } = effectiveCap(platformCap, posting)
  const gapMs = (posting.minGapMinutes ?? 0) * MINUTE_MS
  const times = candidates.length
    ? await committedTimes(input.accountId, input.workspaceId, from - SPAN_MS, until + SPAN_MS, input.excludeId)
    : []
  for (const c of candidates) {
    // A slot holds one post: one already committed in that minute takes it.
    if (times.some((q) => Math.abs(q - c.at) < MINUTE_MS)) continue
    if (Number.isFinite(cap) && dailyCapConflict(times, c.at, cap)) continue
    if (gapConflict(times, c.at, gapMs)) continue
    return { ok: true, at: new Date(c.at), slot: c.slot, timezone }
  }
  return {
    ok: false,
    code: 'no_free_slot',
    message:
      'Every posting slot on this account is taken, or full under its daily limits, for as far ahead as posts can be scheduled. ' +
      'The draft is saved. Add slots, or schedule it at an explicit time.',
  }
}
