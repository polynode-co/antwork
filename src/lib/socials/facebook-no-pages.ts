import { Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'

/**
 * Remember that a plain Facebook connect came back with zero Pages, so the
 * next one asks for business access without being told to.
 *
 * The no-Pages panel's retry already asks for it
 * (`no_facebook_pages_retry_business`), and the business-access attempt finds
 * the Pages. But pressing the ordinary Connect button again
 * re-sends the plain grant Meta already holds and comes back with zero Pages
 * every time. The same happens from every other entry point (the AI's
 * `/connect/facebook` link, onboarding), none of which shows the panel.
 *
 * So the escalation lives here, keyed on the user, and the connect route
 * applies it whatever button started the connect. A day, because a user who
 * came back with zero Pages and then made a Page or found the portfolio is
 * done within minutes, and a stale flag only costs Meta's asset picker.
 */
const FIELD = 'facebookNoPagesAt'
const WINDOW_MS = 24 * 60 * 60 * 1000

export async function rememberFacebookNoPages(userId: string): Promise<void> {
  try {
    await getAdminDb().collection('users').doc(userId).set({ [FIELD]: Timestamp.now() }, { merge: true })
  } catch (error) {
    // error-reporting: log-only — best effort; without it the next connect is
    // the plain one, exactly as before.
    console.warn('[facebook] could not remember a no-Pages connect', error)
  }
}

export async function recentlyFoundNoFacebookPages(userId: string, now: number = Date.now()): Promise<boolean> {
  try {
    const snap = await getAdminDb().collection('users').doc(userId).get()
    const at = snap.get(FIELD) as Timestamp | undefined
    return !!at && now - at.toMillis() < WINDOW_MS
  } catch (error) {
    // error-reporting: log-only — an unreadable flag means the plain connect,
    // which is what every connect was before this existed.
    console.warn('[facebook] could not read the no-Pages flag', error)
    return false
  }
}
