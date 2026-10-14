import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import { normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { reportServerError } from '@/lib/server-error-reporting'
import type { SocialAccount } from '@/types/database'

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
 */
export const DAILY_POST_CAPS: Record<CapTier, Record<Platform, number>> = {
  free: { x: 15, threads: 50, instagram: 50, linkedin: 25, facebook: 25, tiktok: 15, pinterest: 15, youtube: 10 },
  paid: { x: 50, threads: 150, instagram: 50, linkedin: 50, facebook: 35, tiktok: 25, pinterest: 25, youtube: 25 },
}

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
