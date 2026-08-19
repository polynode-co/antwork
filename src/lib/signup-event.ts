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
 * Attribution is read from the user document rather than from the caller: it is
 * already persisted by `createUserProfile`, so it cannot be shaped by a request
 * body and it survives the browser that wrote it.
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
        first: data?.attribution?.first as Record<string, unknown> | undefined,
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
        channel: claim.first?.channel ?? 'unknown',
        source: claim.first?.source ?? null,
        campaign: claim.first?.campaign ?? null,
        landing_path: claim.first?.landingPath ?? null,
      },
      {
        // Without these the person record has no email, which is exactly what
        // made the 2026-08-18 signup unfindable in PostHog.
        set: {
          email: claim.email ?? null,
          name: claim.displayName ?? null,
        },
        // First-touch acquisition. `setOnce` so a later server event cannot
        // overwrite the channel someone actually arrived through.
        setOnce: {
          signup_channel: claim.first?.channel ?? 'unknown',
          signup_source: claim.first?.source ?? null,
          signup_campaign: claim.first?.campaign ?? null,
          signup_landing_path: claim.first?.landingPath ?? null,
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
