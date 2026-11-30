import type { ScheduledPost, SocialAccount } from '@/types/database'
import { connectionExpiry, daysUntil } from '@/lib/socials/account-attention'
import { getPlatformSpecs, isMediaRequired } from '@/lib/platforms/common/media-specs'
import { brokenAccounts, firstCommentSkippedPosts, reconnectBlockedPosts, xTooLongPosts } from '@/lib/support/broken-accounts'
import { waitingUntil } from '@/lib/posts/our-side-failure'

/**
 * What the workspace Home shows, computed from data the app already holds:
 * the workspace's posts (WorkspaceContext) and its connected accounts.
 *
 * Pure so the ranking and the edge cases are testable without a DOM. Nothing
 * here fetches; a Home that cost extra reads on every open would be a poor
 * trade for a page whose job is to be glanced at. The one exception is the
 * caller's: the workspace's routines, read once per open for
 * `routineNotListening`, because a run about to be missed is worth a handful
 * of reads and nothing the app already holds can say it.
 */

const DAY = 86_400_000

export type NeedKind =
  | 'firstPost'
  | 'connectAi'
  | 'connectAccount'
  | 'failed'
  | 'willFail'
  | 'xTooLong'
  | 'routineNotListening'
  | 'reconnect'
  | 'firstCommentSkipped'
  | 'expiring'
  | 'emptyWeek'
  | 'needsMedia'
  | 'staleDrafts'

export interface Need {
  kind: NeedKind
  /** Posts or accounts this item is about. */
  count: number
  /** Account names, for the reconnect/expiring items. */
  names: string[]
  /** Soonest expiry in days (expiring), or the oldest draft's age (staleDrafts). */
  days: number | null
  /**
   * Where the item's action goes, under the workspace, when it is not the
   * kind's fixed page: `needsMedia` about one post opens it with media open.
   */
  path?: string
}

/** A draft untouched this long is worth a nudge; younger ones are work in progress. */
export const STALE_DRAFT_DAYS = 7
/** How far ahead "nothing scheduled" looks. */
export const EMPTY_WEEK_DAYS = 7
/** An account that has not published for this long is called quiet. */
export const QUIET_DAYS = 14

const time = (d: Date | undefined | null): number => (d ? new Date(d).getTime() : NaN)

const accountName = (a: SocialAccount) => a.accountName || a.accountHandle || a.platform

/**
 * Ordered by what it costs to ignore. Setup comes first while it is missing
 * (nothing else can happen without an account or an AI), then posts that
 * already failed (something the user expected did not happen), scheduled posts
 * that will fail because their account needs reconnecting or because X holds
 * the account to 280 and they are longer, other accounts that
 * cannot publish, scheduled posts whose first comment will be refused, accounts
 * that will stop, the empty week, drafts that cannot publish without media, then other
 * drafts.
 *
 * Every item is derived and leaves when its cause is resolved; Home has no
 * dismiss. `aiSettled` is undefined when the caller does not know yet (the
 * client poll has not answered), which shows no AI item rather than a wrong one.
 * Home renders the week itself, so it passes `emptyWeek: false`.
 */
export function buildNeeds(
  accounts: SocialAccount[],
  posts: ScheduledPost[],
  now = Date.now(),
  options: {
    aiSettled?: boolean
    emptyWeek?: boolean
    firstPost?: string | null
    /** Routines that will not run unless the user acts; the caller reads them (`useRoutineWarnings`). */
    routineWarnings?: { id: string; name: string }[]
    /** The owner is on Free, so no first comment posts whatever the account (`firstCommentSkippedPosts`). */
    firstCommentLocked?: boolean
  } = {}
): Need[] {
  const needs: Need[] = []

  // AI and an account are connected and nothing is drafted yet: the one step
  // left is asking the AI for a first post. The caller decides (it holds the
  // client poll); the value is the account the prompt names.
  if (options.firstPost) needs.push({ kind: 'firstPost', count: 0, names: [options.firstPost], days: null })

  if (accounts.length === 0) needs.push({ kind: 'connectAccount', count: 0, names: [], days: null })
  if (options.aiSettled === false) needs.push({ kind: 'connectAi', count: 0, names: [], days: null })

  // A post waiting for YouTube's daily upload reset needs nobody (`waitingUntil`).
  const failed = posts.filter(p => p.status === 'failed' && !p.deletedAt && !waitingUntil(p))
  if (failed.length > 0) needs.push({ kind: 'failed', count: failed.length, names: [], days: null })

  // Scheduled posts on an account that needs reconnecting (#3274): failures
  // already decided, only not yet happened, so they sit right under the ones
  // that did. The account goes in this item, not again in `reconnect`.
  const doomed = reconnectBlockedPosts(posts, accounts)
  const doomedAccounts = new Set(doomed.map(p => p.accountId))
  if (doomed.length > 0) {
    needs.push({
      kind: 'willFail',
      count: doomed.length,
      names: accounts.filter(a => doomedAccounts.has(a.id)).map(accountName),
      days: null,
    })
  }

  // Scheduled X posts over 280 on an account X holds to 280 (#3492): refused
  // at their slot like the ones above, unless trimmed or split first.
  const tooLong = xTooLongPosts(posts, accounts, now)
  if (tooLong.length > 0) {
    const ids = new Set(tooLong.map(p => p.accountId))
    needs.push({
      kind: 'xTooLong',
      count: tooLong.length,
      names: accounts.filter(a => ids.has(a.id)).map(accountName),
      days: null,
      ...(tooLong.length === 1 ? { path: `/compose?postId=${tooLong[0].id}` } : {}),
    })
  }

  // A ChatGPT routine whose next run will not start (#3005): a post about to
  // be missed, so it sits right under the ones that already were.
  const deaf = options.routineWarnings ?? []
  if (deaf.length > 0) {
    needs.push({
      kind: 'routineNotListening',
      count: deaf.length,
      names: deaf.map(r => r.name),
      days: null,
      path: deaf.length === 1 ? `/routines/${deaf[0].id}?setup=1` : undefined,
    })
  }

  const broken = brokenAccounts(accounts).filter(a => !doomedAccounts.has(a.id))
  if (broken.length > 0) {
    needs.push({ kind: 'reconnect', count: broken.length, names: broken.map(accountName), days: null })
  }

  // Scheduled posts whose first comment the network will refuse (#3402): the
  // post goes out, the comment does not, unless the account is reconnected.
  const commentless = firstCommentSkippedPosts(posts, accounts, { locked: options.firstCommentLocked })
  if (commentless.length > 0) {
    const ids = new Set(commentless.map(p => p.accountId))
    needs.push({
      kind: 'firstCommentSkipped',
      count: commentless.length,
      names: accounts.filter(a => ids.has(a.id)).map(accountName),
      days: null,
    })
  }

  const expiring = accounts.filter(a => a.tokenHealthStatus === 'expiring_soon')
  if (expiring.length > 0) {
    const days = expiring
      .map(a => daysUntil(connectionExpiry(a), now))
      .filter((d): d is number => d !== null && d > 0)
    needs.push({
      kind: 'expiring',
      count: expiring.length,
      names: expiring.map(accountName),
      days: days.length ? Math.min(...days) : null,
    })
  }

  if (accounts.length > 0 && options.emptyWeek !== false) {
    const horizon = now + EMPTY_WEEK_DAYS * DAY
    const upcoming = posts.some(p => {
      const t = time(p.scheduledFor)
      return p.status === 'scheduled' && t >= now && t <= horizon
    })
    if (!upcoming) needs.push({ kind: 'emptyWeek', count: 0, names: [], days: EMPTY_WEEK_DAYS })
  }

  // Drafts for a platform that will not publish without media, with none
  // attached. TikTok drafts written from a chat can be captions alone, even a
  // whole planned week that could never go out, and nothing outside the
  // composer said so. Counted here
  // rather than among stale drafts: the fix is a file, not a review.
  const medialess = posts.filter(needsMedia)
  if (medialess.length > 0) {
    const platforms = [...new Set(medialess.map(p => platformDisplayName(p.platform)))]
    needs.push({
      kind: 'needsMedia',
      count: medialess.length,
      names: platforms,
      days: null,
      ...(medialess.length === 1 ? { path: `/compose?postId=${medialess[0].id}&focus=media` } : {}),
    })
  }

  const stale = posts.filter(p => {
    if (p.status !== 'draft' || p.deletedAt || needsMedia(p)) return false
    const t = time(p.createdAt)
    return Number.isFinite(t) && now - t >= STALE_DRAFT_DAYS * DAY
  })
  if (stale.length > 0) {
    const oldest = Math.min(...stale.map(p => time(p.createdAt)))
    needs.push({
      kind: 'staleDrafts',
      count: stale.length,
      names: [],
      days: Math.floor((now - oldest) / DAY),
    })
  }

  return needs
}

/** A live draft on a platform that refuses to publish it without media, with none attached. */
function needsMedia(p: ScheduledPost): boolean {
  if (p.status !== 'draft' || p.deletedAt || !p.platform) return false
  return isMediaRequired(p.platform) && !(p.content?.mediaUrls?.length)
}

/** "TikTok", not "tiktok"; "X (Twitter)" stays as the specs name it. */
function platformDisplayName(platform: ScheduledPost['platform']): string {
  return (platform && getPlatformSpecs(platform)?.displayName) || platform || ''
}

/** The next scheduled posts, soonest first. */
export function upcomingPosts(posts: ScheduledPost[], now = Date.now(), limit = 5): ScheduledPost[] {
  return posts
    .filter(p => p.status === 'scheduled' && time(p.scheduledFor) >= now)
    .sort((a, b) => time(a.scheduledFor) - time(b.scheduledFor))
    .slice(0, limit)
}

export type AccountState = 'cannotPublish' | 'expiring' | 'failed' | 'quiet' | 'never' | 'healthy'

export interface AccountRow {
  account: SocialAccount
  lastPublishedAt: Date | null
  /** Sum of impressions across this account's posts published in the last 30 days. */
  reach30d: number
  state: AccountState
  /** Days since the last post (quiet) or until expiry (expiring). */
  days: number | null
}

/**
 * One row per account, worst first. The state is the most important
 * thing about the account, so a token that cannot publish outranks a failed
 * post, which outranks an account that has simply gone quiet.
 */
export function accountRows(
  accounts: SocialAccount[],
  posts: ScheduledPost[],
  now = Date.now()
): AccountRow[] {
  const since = now - 30 * DAY
  const rows = accounts.map((account): AccountRow => {
    const mine = posts.filter(p => p.accountId === account.id && !p.deletedAt)
    const published = mine.filter(p => p.status === 'published')
    const lastT = Math.max(...published.map(p => time(p.publishedAt ?? p.scheduledFor)).filter(Number.isFinite))
    const lastPublishedAt = Number.isFinite(lastT) ? new Date(lastT) : null

    let reach30d = 0
    for (const p of published) {
      const t = time(p.publishedAt ?? p.scheduledFor)
      if (!(t >= since)) continue
      const m = p.platformMetrics?.[account.platform]?.metrics
      reach30d += m?.impressions ?? 0
    }

    const status = account.tokenHealthStatus
    let state: AccountState
    let days: number | null = null
    if (status === 'expired' || status === 'needs_reconnection') state = 'cannotPublish'
    else if (status === 'expiring_soon') {
      state = 'expiring'
      days = daysUntil(account.expiresAt ? new Date(account.expiresAt) : undefined, now)
    } else if (mine.some(p => p.status === 'failed' && !waitingUntil(p))) state = 'failed'
    else if (!lastPublishedAt) state = 'never'
    else {
      const idle = Math.floor((now - lastPublishedAt.getTime()) / DAY)
      if (idle >= QUIET_DAYS) {
        state = 'quiet'
        days = idle
      } else state = 'healthy'
    }
    return { account, lastPublishedAt, reach30d, state, days }
  })

  const rank: Record<AccountState, number> = {
    cannotPublish: 0,
    failed: 1,
    expiring: 2,
    quiet: 3,
    never: 4,
    healthy: 5,
  }
  return rows.sort((a, b) => rank[a.state] - rank[b.state])
}
