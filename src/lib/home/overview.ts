import type { ScheduledPost, SocialAccount } from '@/types/database'
import { connectionExpiry, daysUntil } from '@/lib/socials/account-attention'
import { isManagerCampaign } from '@/lib/manager/manager-prompt'

/**
 * What the workspace Home shows, computed from data the app already holds:
 * the workspace's posts (WorkspaceContext) and its connected accounts.
 *
 * Pure so the ranking and the edge cases are testable without a DOM. Nothing
 * here fetches; a Home that cost extra reads on every open would be a poor
 * trade for a page whose job is to be glanced at.
 */

const DAY = 86_400_000

export type NeedKind =
  | 'firstPost'
  | 'managerRun'
  | 'connectAi'
  | 'connectAccount'
  | 'failed'
  | 'reconnect'
  | 'managerDrafts'
  | 'expiring'
  | 'emptyWeek'
  | 'staleDrafts'

export interface Need {
  kind: NeedKind
  /** Posts or accounts this item is about. */
  count: number
  /** Account names, for the reconnect/expiring items. */
  names: string[]
  /** Soonest expiry in days (expiring), or the oldest draft's age (staleDrafts). */
  days: number | null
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
 * already failed (something the user expected did not happen), accounts that
 * cannot publish, drafts the AI manager left for review, accounts that will
 * stop, the empty week, then other drafts.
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
    /** The manager's reminder went out today and these days are empty. */
    managerRun?: { emptyDays: number; client: string } | null
  } = {}
): Need[] {
  const needs: Need[] = []

  // AI and an account are connected and nothing is drafted yet: the one step
  // left is asking the AI for a first post. The caller decides (it holds the
  // client poll); the value is the account the prompt names.
  if (options.firstPost) needs.push({ kind: 'firstPost', count: 0, names: [options.firstPost], days: null })

  if (accounts.length === 0) needs.push({ kind: 'connectAccount', count: 0, names: [], days: null })
  if (options.aiSettled === false) needs.push({ kind: 'connectAi', count: 0, names: [], days: null })

  const failed = posts.filter(p => p.status === 'failed' && !p.deletedAt)
  if (failed.length > 0) needs.push({ kind: 'failed', count: failed.length, names: [], days: null })

  const broken = accounts.filter(
    a => a.tokenHealthStatus === 'expired' || a.tokenHealthStatus === 'needs_reconnection'
  )
  if (broken.length > 0) {
    needs.push({ kind: 'reconnect', count: broken.length, names: broken.map(accountName), days: null })
  }

  // The manager's reminder fired today: the prompt that fills the week is one
  // click away, so it sits with the manager's own drafts.
  if (options.managerRun) {
    needs.push({ kind: 'managerRun', count: options.managerRun.emptyDays, names: [options.managerRun.client], days: null })
  }

  // Drafts the always-on manager wrote (campaignId manager-<date>), waiting
  // for the user. Counted apart from stale drafts: these are fresh by design.
  const managerDrafts = posts.filter(p => p.status === 'draft' && !p.deletedAt && isManagerCampaign(p.campaignId))
  if (managerDrafts.length > 0) {
    needs.push({ kind: 'managerDrafts', count: managerDrafts.length, names: [], days: null })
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

  const stale = posts.filter(p => {
    if (p.status !== 'draft' || p.deletedAt || isManagerCampaign(p.campaignId)) return false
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
    } else if (mine.some(p => p.status === 'failed')) state = 'failed'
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
