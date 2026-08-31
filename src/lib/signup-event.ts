import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer } from '@/lib/server-analytics'
import { normalizeAuthMethod } from '@/lib/auth-method'
import { EVENTS } from '@/lib/events'

/** Where an account came into existence. */
export type SignupSurface = 'web' | 'mcp'

/**
 * Emit `sign_up` to PostHog, at most once per account, ever.
 *
 * Two reasons this is server-side and latched rather than a browser capture.
 *
 * **It was undercounting.** On 2026-08-18 a genuine prd signup produced zero
 * PostHog events of any kind — no `sign_up`, no `$pageview`, no person record —
 * while the Firestore profile write, the attribution write and the welcome-email
 * fetch all completed in the same browser tick. The app ran end to end; only
 * delivery to `eu.posthog.com` was lost, to a tracker blocker or a network
 * block. A first-party API route cannot be made to disappear that way.
 *
 * **It would overcount.** The client guard that triggers the web path stays true
 * for a whole first session and fires the request fire-and-forget, so a reload
 * can call it twice. And there is a second emitter: an account can also come
 * into existence in agent-service, at the MCP OAuth token exchange, for a user
 * who never opens the web app at all. `sign_up` is the denominator of every
 * funnel in this project, so two emitters without a shared guard is worse than
 * the blocked-browser problem this replaces.
 *
 * `signupEventCapturedAt` is that shared guard: one field on the user document,
 * written by nothing else, claimed in a transaction before the event is sent.
 * Both languages claim the same field, so whichever surface reaches an account
 * first wins and the other becomes a no-op. The Python half is
 * `claim_signup_event` in `agent-service/app/firestore/users.py`.
 *
 * Acquisition attribution is NOT carried here. It used to be read off
 * `users/{uid}.attribution`, a browser-captured copy this project maintained
 * because `person_profiles: 'identified_only'` left PostHog with no anonymous
 * person to stamp. That flag is now `'always'`, so PostHog records first touch
 * itself and `identify` merges it onto the user at signup.
 *
 * Never throws — a signup must not fail because analytics did.
 */
export async function captureSignUpOnce(
  userId: string,
  options: { providerId?: unknown; surface: SignupSurface },
): Promise<void> {
  try {
    const db = getAdminDb()
    const userRef = db.collection('users').doc(userId)

    const claim = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef)
      const data = snap.data()

      if (!snap.exists || data?.signupEventCapturedAt) {
        return null
      }

      tx.update(userRef, { signupEventCapturedAt: FieldValue.serverTimestamp() })
      return {
        email: data?.email as string | undefined,
        displayName: data?.displayName as string | undefined,
      }
    })

    if (!claim) {
      return
    }

    const providerId =
      typeof options.providerId === 'string' ? options.providerId : 'unknown'

    await captureServer(
      userId,
      EVENTS.SIGN_UP,
      {
        method: normalizeAuthMethod(providerId),
        provider_id: providerId,
        // Which half of the product the account was born in. An MCP-first user
        // has no browser session to attribute, so without this the two origins
        // are indistinguishable in the funnel.
        signup_surface: options.surface,
      },
      {
        // Without these the person record has no email, which is exactly what
        // made the 2026-08-18 signup unfindable in PostHog.
        set: {
          email: claim.email ?? null,
          name: claim.displayName ?? null,
          // The tier, from the first moment there is a person to put it on.
          //
          // Every billing emitter writes these, but every one of them fires on
          // a billing MOVEMENT — so a user who signs up and stays inside the
          // free allowance would never get them. So people carried no tier and no funnel
          // anywhere could be split by paid vs free.
          //
          // A new account is `usage` by definition (`billingModel` is stamped
          // at signup) with nothing connected, so both values are known without
          // reading anything.
          billing_model: 'usage',
          billable_accounts: 0,
          is_paying: false,
        },
        // Acquisition is deliberately NOT set here. PostHog owns first touch
        // now: `person_profiles: 'always'` gives the anonymous visitor a person,
        // the SDK stamps `$initial_referring_domain` / `$initial_utm_*` on it,
        // and `identify` at signup carries those onto this user. A server-side
        // `setOnce` would race that merge and could pin a worse value first.
        setOnce: {
          signup_surface: options.surface,
        },
      },
    )
  } catch (error) {
    // error-reporting: log-only — this runs inside the analytics path, and the
    // signup itself has already succeeded by the time we get here.
    console.error('[signup-event] failed to capture sign_up', error)
  }
}
