import type { DailyCapOutlook } from '@/lib/posts/daily-cap'

/**
 * What `GET /api/workspace/[id]/limits` answers, and how the web reads it.
 *
 * Every figure is the server's: the cap, the counts and what is left come from
 * `dailyCapOutlook` and `getPostQuotaSnapshot`. This file only decides what a
 * figure looks like, never what it is. Pure, so the browser can import it.
 */
export interface WorkspaceLimits {
  posts: {
    plan: string
    used: number
    /** Null: no monthly cap on this plan, so nothing is counted. */
    limit: number | null
    remaining: number | null
    cycleStart: string
    cycleEnd: string
    /** The count could not be taken: `used` is unknown, not zero. */
    usageUnavailable?: true
  }
  /** Active accounts by id; null for a platform with no cap. */
  accounts: Record<string, DailyCapOutlook | null>
}

export type DailyCapLevel = 'ok' | 'low' | 'full'

/** One account's cap, ready to print. Null when there is nothing honest to say. */
export interface DailyCapView {
  left: number
  limit: number
  level: DailyCapLevel
}

/**
 * "Close to the cap": a fifth of it or less left. A display threshold, not a
 * limit; the cap itself is `limit`.
 */
const LOW_SHARE = 0.2

export function dailyCapView(outlook: DailyCapOutlook | null | undefined): DailyCapView | null {
  if (!outlook || outlook.leftNext24h === undefined) return null
  const left = outlook.leftNext24h
  const limit = outlook.limit
  const level: DailyCapLevel = left <= 0 ? 'full' : left <= Math.ceil(limit * LOW_SHARE) ? 'low' : 'ok'
  return { left, limit, level }
}

/**
 * The monthly quota line: `none` when the plan has no monthly cap (say so,
 * calmly), `count` when it has one and the count was read, null when it has
 * one but the count is unknown (say nothing rather than a wrong number).
 */
export type MonthlyQuotaView = { kind: 'none' } | { kind: 'count'; used: number; limit: number }

export function monthlyQuotaView(posts: WorkspaceLimits['posts'] | null | undefined): MonthlyQuotaView | null {
  if (!posts) return null
  if (posts.limit === null) return { kind: 'none' }
  if (posts.usageUnavailable) return null
  return { kind: 'count', used: posts.used, limit: posts.limit }
}
