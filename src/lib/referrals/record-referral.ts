import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'

/**
 * Who referred a new account, recorded at signup.
 *
 * The referral program (decided 2026-11-10: the referrer earns 30% of what the
 * referred customer pays, while the referrer stays a customer) needs the link
 * between the two before anything is paid, so referrals made before payouts
 * exist still count. This is that link and nothing more: no payout, no copy.
 *
 * A referral link is `antwork.io/?ref=<referrer's uid>`. The signup context's
 * `landingUrl` is the browser's first touch (PostHog's own record), so a visitor
 * who arrived on a referral link and signed up days later on the consent page
 * is still credited. Written once (`referredBy` never changes), never to the
 * user themselves, and only when the referrer is a real account.
 */

const UID = /^[A-Za-z0-9]{20,40}$/

/** The referrer's uid from a first page's `?ref=`, or null. */
export function referrerIdFromLanding(landingUrl: string | undefined): string | null {
  if (!landingUrl) return null
  let ref: string | null = null
  try {
    ref = new URL(landingUrl, 'https://antwork.io').searchParams.get('ref')
  } catch {
    // error-reporting: log-only — an unparseable first page names no referrer.
    return null
  }
  return ref && UID.test(ref) ? ref : null
}

/** Never throws: a signup must not fail because a referral could not be read. */
export async function recordReferral(userId: string, landingUrl: string | undefined): Promise<string | null> {
  const referrerId = referrerIdFromLanding(landingUrl)
  if (!referrerId || referrerId === userId) return null
  try {
    const db = getAdminDb()
    const referrer = await db.collection('users').doc(referrerId).get()
    if (!referrer.exists) return null
    const userRef = db.collection('users').doc(userId)
    const recorded = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef)
      if (!snap.exists || snap.get('referredBy')) return false
      tx.update(userRef, { referredBy: referrerId, referredAt: FieldValue.serverTimestamp() })
      return true
    })
    if (!recorded) return null
    await captureServer(referrerId, EVENTS.REFERRAL_SIGNUP, { referred_user_id: userId })
    return referrerId
  } catch (error) {
    // error-reporting: log-only — the referral is lost for this signup, the signup is not.
    console.warn('[referral] could not record the referrer:', error)
    return null
  }
}
