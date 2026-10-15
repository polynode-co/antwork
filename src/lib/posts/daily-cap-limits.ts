import type { SocialAccount } from '@/types/database'
import rules from '@/lib/platforms/common/platform-rules.json'

/**
 * The daily cap figures, with no server imports.
 *
 * Split from `daily-cap.ts`, which imports firebase-admin, so the public
 * /docs/limits page can render the table from the same constant the server
 * enforces without pulling the admin SDK into a static page.
 */

type Platform = SocialAccount['platform']

/** Free owners, and owners paying for accounts (or comped). */
export type CapTier = 'free' | 'paid'

/**
 * Most posts one connected account may publish per rolling 24 hours.
 *
 * Every platform is capped, like Buffer's per-network daily limits. Two
 * reasons, neither of them "posting a lot is wrong":
 *
 * - X spends one app-wide API quota. One free account can spend it for everyone.
 * - Volume that reads as automated spam can get the whole developer app
 *   restricted by X or Meta, for every user, not just the one posting.
 *
 * Free sits well above an ordinary posting day; Instagram's 50 is also Meta's own limit. Paid
 * sits at or near Buffer's published limits, so the higher tier is a
 * reason to upgrade rather than a wall.
 *
 * The figures live in `dailyPostCaps` in platform-rules.json, so the MCP
 * server (which tells the model the limit before it drafts) reads the same
 * numbers this enforces.
 */
export const DAILY_POST_CAPS: Record<CapTier, Record<Platform, number>> = rules.dailyPostCaps

