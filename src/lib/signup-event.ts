import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { captureServer, linkAnonymousVisitor } from '@/lib/server-analytics'
import { normalizeAuthMethod, signupAiClientFromUrl } from '@/lib/auth-method'
import { EVENTS } from '@/lib/events'
import { getLocale } from '@/i18n/config'
import { plansLaunchedAt } from '@/lib/billing/billing-model'
import { stampSignupTrial } from '@/lib/billing/plans-trial'
import { signupSource, type SignupContext } from '@/lib/signup-acquisition'
import { acquisitionProperties, buildAcquisition } from '@/lib/acquisition'
import { isValidTimeZone } from '@/lib/billing/trial-deadline'

/**
 * The browser's zone to stamp as `users.timeZone` at signup, or null. Only
 * when the user has none yet: the trial-status banner and the user's own
 * choice write it later, and those win. Without it the trial-ending emails
 * printed "(UTC)" for anyone who never opened the billing banner.
 */
export function signupTimeZoneStamp(
  user: FirebaseFirestore.DocumentData | undefined,
  source: SignupContext | undefined,
): string | null {
  if (isValidTimeZone(user?.timeZone)) return null
  return isValidTimeZone(source?.timeZone) ? source!.timeZone! : null
}

/**
 * Where the account came FROM.
 *
 * Not which runtime wrote the row: an MCP-first user still signs in on our own
 * consent page, so the web path claims the latch for them too. Deciding it that
 * way made this constant — every account read as 'web', and the welcome
 * email's branches on it could never differ.
 *
 * 'mcp' now means the signup happened on /oauth/consent, which exists only as
 * the destination of the agent service's /authorize redirect. The Python half
 * (`claim_signup_event`) still stamps 'mcp' when it wins the latch, which is
 * the case where no browser was involved at all.
 */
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
 * The account's channel is recorded here too, on `users/{uid}.acquisition`
 * and as `acquisition_*` (#3289, `acquisition.ts`). PostHog's own first touch
 * (`$initial_*`, merged by `identify`) only exists for a visitor who took the
 * analytics cookie; this record exists for every account.
 *
 * This event only snapshots that first touch (persons-on-events) when the merge
 * reaches PostHog before it, so this function sends the merge itself, from the
 * browser's anonymous id, before capturing. See `linkAnonymousVisitor`.
 *
 * Never throws — a signup must not fail because analytics did.
 *
 * Returns whether THIS call took the claim. The caller uses it to decide
 * whether the account is new to us at all: the admin signup notification hangs
 * off the same latch, so a reload cannot send a second one, and nothing needs a
 * separate Firestore transaction to work that out.
 */
export async function captureSignUpOnce(
  userId: string,
  options: {
    providerId?: unknown
    surface: SignupSurface
    locale?: unknown
    anonDistinctId?: unknown
    /** The browser's first touch (`readSignupContext`), already sanitized. */
    source?: SignupContext
    /** The visit the signup happened in (`readLastTouch`), already sanitized. */
    lastTouch?: SignupContext
    /** The AI client a consent-screen signup is for (`signupAiClientFromUrl`). Client-supplied. */
    aiClient?: unknown
    /** The partner this signup was attributed to (`recordPartnerSignup`), already validated. */
    partner?: string
  },
): Promise<boolean> {
  try {
    const db = getAdminDb()
    const userRef = db.collection('users').doc(userId)

    const providerId =
      typeof options.providerId === 'string' ? options.providerId : 'unknown'

    // The URL the signup happened on names the AI when it is the consent screen
    // (or the email link back to it). A visitor whose FIRST page was the
    // consent screen but who signed up somewhere else (the home page, /login)
    // still has it in the first-touch landing URL, which carries the consent
    // query: before this, those signups said surface=web and no AI at all.
    const rawAiClient =
      typeof options.aiClient === 'string' && options.aiClient.trim()
        ? options.aiClient
        : signupAiClientFromUrl(options.source?.landingUrl)
    const aiClient =
      typeof rawAiClient === 'string'
        ? rawAiClient.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 60) || undefined
        : undefined

    const locale = getLocale(typeof options.locale === 'string' ? options.locale : undefined)

    // The account's channel, recorded here whatever the visitor's cookie
    // choice (#3289): `acquisition.ts` says what is in it and why it needs no
    // consent. An AI client's consent screen makes it that AI's.
    const acquisition = buildAcquisition({
      first: options.source,
      last: options.lastTouch,
      aiClient,
      locale,
    })

    const claim = await db.runTransaction(async (tx) => {
      const snap = await tx.get(userRef)
      const data = snap.data()
      if (!snap.exists) return null

      // Stamped even when the latch is already taken: an MCP-first signup is
      // claimed by the agent service, which has no browser zone to give.
      const timeZone = signupTimeZoneStamp(data, options.source)
      if (data?.signupEventCapturedAt) {
        if (timeZone) tx.update(userRef, { timeZone })
        return null
      }

      tx.update(userRef, {
        signupEventCapturedAt: FieldValue.serverTimestamp(),
        ...(timeZone ? { timeZone } : {}),
        // Written once, with the claim: first touch is never overwritten.
        ...(data?.acquisition ? {} : { acquisition: { ...acquisition, captured_at: FieldValue.serverTimestamp() } }),
      })
      return {
        email: data?.email as string | undefined,
        displayName: data?.displayName as string | undefined,
      }
    })

    if (!claim) {
      return false
    }

    const acquisitionProps = acquisitionProperties(acquisition)

    // Client-supplied, so bounded. PostHog refuses to merge a person that is
    // already identified, so a forged id can only claim an anonymous visitor.
    const anonDistinctId =
      typeof options.anonDistinctId === 'string' &&
      options.anonDistinctId.length > 0 &&
      options.anonDistinctId.length <= 200
        ? options.anonDistinctId
        : undefined

    await linkAnonymousVisitor(userId, anonDistinctId)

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
        // Where the signup came from, on the event itself (#2728): UTM tags,
        // referring domain and landing path. PostHog's person `$initial_*`
        // holds this too when the visitor took the analytics cookie, but only
        // through a join, and for a visitor who said no (no anonymous person
        // to link) it is the only record. Event properties, not person ones,
        // so nothing races the `identify` merge.
        ...signupSource(options.source),
        // The AI the consent screen was for ("Claude", "ChatGPT"). An
        // MCP-first signup otherwise named its AI only at a later tool call.
        ...(aiClient ? { ai_client: aiClient } : {}),
        // The account's recorded channel (#3289), the same values as on
        // `users/{uid}.acquisition`.
        ...acquisitionProps.event,
        // The partner program (#3401): the partner whose link brought them.
        ...(options.partner ? { partner: options.partner } : {}),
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
          // A new account's model follows from when it was born: `plans` once
          // the plans have launched, `usage` before. Nothing is connected yet,
          // so both values are known without reading anything.
          billing_model: newUserBillingModel(),
          billable_accounts: 0,
          is_paying: false,
          // Which language to write to this person in.
          //
          // Set here rather than left to the browser because the lifecycle
          // welcome email branches on it, and the person it most needs to be
          // right for is the one who has not opened the web app yet. An MCP
          // signup carries no locale at all, so it lands on the default.
          //
          // `$set`, not `$set_once`: the language switcher writes this too, and
          // someone who changes their language should be written to in it.
          locale,
          // The visit the signup happened in (#3289).
          ...acquisitionProps.set,
          ...(options.partner ? { partner: options.partner } : {}),
        },
        // PostHog's own `$initial_*` are left to PostHog: the SDK stamps them
        // on the anonymous visitor and `identify` carries them over. Ours are
        // `acquisition_*`, separate names, so nothing races that merge, and
        // they exist for the visitors PostHog has no first touch for (#3289).
        setOnce: {
          signup_surface: options.surface,
          ...acquisitionProps.setOnce,
        },
      },
    )

    // The sign-up trial, and its `trial_started`, at the sign-up itself and
    // after it, so the funnel's steps land in order. Provisioning stamps it
    // too, but a sign-up that never creates a workspace never got there and
    // was missing from the trial funnel (#3202). Shares the `proTrialEndsAt`
    // latch with provisioning, so it is written and emitted once. Never throws.
    await stampSignupTrial(userId)

    return true
  } catch (error) {
    // error-reporting: log-only — this runs inside the analytics path, and the
    // signup itself has already succeeded by the time we get here.
    console.error('[signup-event] failed to capture sign_up', error)
    // Not claimed, as far as the caller is concerned. The latch may well have
    // been taken before the throw, so this errs toward sending no admin
    // notification rather than sending a second one.
    return false
  }
}

/** The billing model of a document created now (`resolveBillingModel`). */
function newUserBillingModel(): 'usage' | 'plans' {
  const launchedAt = plansLaunchedAt()
  return launchedAt !== null && Date.now() >= launchedAt ? 'plans' : 'usage'
}
