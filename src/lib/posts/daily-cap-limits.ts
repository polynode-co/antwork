import type { SocialAccount } from '@/types/database'
import { normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { hasProAccess } from '@/lib/billing/entitlements'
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

/**
 * Most posts one account may have waiting at `scheduled` at once, like
 * Buffer's per-channel queue (10 on its free plan). Ours is generous: it stops
 * a runaway agent, not a busy calendar. An agent can queue hundreds of posts in one burst,
 * every one of them past its cap.
 *
 * Here rather than in `daily-cap.ts` so /docs/limits can print it.
 */
export const QUEUED_POST_CAPS: Record<CapTier, number> = { free: 100, paid: 1000 }

/**
 * The owner's tier, from the user document.
 *
 * Paid means an account subscription exists (`accountSubscriptionId`), the
 * allowance is unlimited (a comp), or the user has Pro or its trial. Not a
 * live Stripe check: this runs on every publish, and a cancelled subscription
 * keeping the higher cap for a while is an acceptable miss. An unreadable
 * document reads as free.
 *
 * Pure, so the browser can share it (the post panel's refresh caption).
 */
export function capTierFromUser(user: Record<string, unknown> | undefined): CapTier {
  if (!user) return 'free'
  if (typeof user.accountSubscriptionId === 'string' && user.accountSubscriptionId) return 'paid'
  if (normalizeAccountAllowance(user.accountAllowance) === null) return 'paid'
  // Free/Pro plans: a paid Pro subscription or the no-card trial.
  if (hasProAccess(user)) return 'paid'
  return 'free'
}
