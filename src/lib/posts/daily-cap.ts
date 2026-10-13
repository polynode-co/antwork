import { Timestamp } from 'firebase-admin/firestore'
import { adminDb } from '@/lib/firebase-admin'
import type { SocialAccount } from '@/types/database'

/**
 * Most posts one connected account may publish per rolling 24 hours, per
 * platform. A platform with no entry is uncapped.
 *
 * X only, because every X post spends the same app-wide API quota: one
 * account can spend it for everyone.
 * The cap sits well above an ordinary posting day,
 * so 15 leaves real users room and stops one account
 * from draining the quota for everyone.
 */
export const DAILY_POST_CAP: Partial<Record<SocialAccount['platform'], number>> = {
  x: 15,
}

const WINDOW_MS = 24 * 60 * 60 * 1000

/**
 * How many posts this account published in the last 24 hours, or null when
 * the count could not be read.
 *
 * Fails open: a missing index or a Firestore hiccup must not stop a post the
 * user asked for. The cap guards a shared quota, not anyone's safety, so the
 * cost of a miss is one extra post.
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
    // error-reporting: log-only — fails open by design, see above.
    console.warn(`[publish] daily cap count skipped for account ${accountId}:`, error)
    return null
  }
}
