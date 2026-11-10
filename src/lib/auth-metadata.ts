/**
 * Was this Firebase Auth account created in the session we are handling right now?
 *
 * This exists because "is this a brand new user" cannot be answered from
 * Firestore. `createUserProfile` used to infer it from `!userSnap.exists()`,
 * but several paths create `users/{uid}` before the auth handler ever runs —
 * `SubscriptionService`'s throttle stamp and `/api/user/activate-free-plan`
 * both use `set(..., { merge: true })`, which creates the document when absent.
 *
 * The Stripe throttle stamp could win that race by a few hundred ms, so
 * `isBrandNewProfile` was false for a genuinely new signup, and both the
 * acquisition attribution and the `sign_up` event were silently skipped.
 *
 * Firebase Auth is the correct source of truth. It also preserves the intended
 * MCP-first behaviour for free: someone who first arrived over MCP already had
 * an auth account, so `creationTime` predates this session and they stay
 * unattributed — which is right, because this browser session is not where they
 * came from.
 */

/** The shape we need from `firebase/auth`'s `User.metadata`. */
export interface AuthUserMetadata {
  creationTime?: string
  lastSignInTime?: string
}

/**
 * True only on the sign-in that created the account.
 *
 * Firebase stamps `creationTime` and `lastSignInTime` identically when an
 * account is created, and only moves `lastSignInTime` on a later sign-in. A
 * page reload does not move it, so this stays true for the whole first session
 * — which is fine, because the caller only writes a profile when one is missing
 * or has no email.
 */
export function isNewlyCreatedAuthUser(metadata: AuthUserMetadata | undefined): boolean {
  const created = metadata?.creationTime
  const lastSignIn = metadata?.lastSignInTime

  // Absent metadata is not evidence of a new account. Treat it as "not new"
  // rather than attributing a returning user to whatever page they happen to
  // be on.
  if (!created || !lastSignIn) {
    return false
  }

  const createdMs = Date.parse(created)
  const lastSignInMs = Date.parse(lastSignIn)

  if (Number.isNaN(createdMs) || Number.isNaN(lastSignInMs)) {
    return false
  }

  return createdMs === lastSignInMs
}

/** How long an account counts as brand new for the first-account step. */
export const BRAND_NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000

/**
 * Was this Firebase Auth account created within the last day?
 *
 * The first-account step is for someone who just signed up (decided
 * 2026-11-10: "only brand-new users see it"). An existing user who connects
 * another AI with no account left to post to gets the plain hand-back instead.
 * A window rather than `isNewlyCreatedAuthUser`, because a signup often signs in
 * again (a magic link in a second tab) before it reaches the consent page.
 * Absent or unreadable metadata is "not new", the same rule as above.
 */
export function isBrandNewAuthUser(metadata: AuthUserMetadata | undefined, now: number = Date.now()): boolean {
  const created = Date.parse(metadata?.creationTime ?? '')
  if (Number.isNaN(created)) return false
  const age = now - created
  return age >= 0 && age <= BRAND_NEW_ACCOUNT_MS
}
