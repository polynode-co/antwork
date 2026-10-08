/**
 * Whether a signed-in Firebase user still has to prove their email.
 *
 * Google sign-ins come back verified, and so does a magic link. The only way
 * to be signed in unverified is an email+password account made through
 * Firebase's public REST API, which the app never offers; the server refuses
 * those tokens outright (`assertVerifiedEmail`). Shared by the app guard and
 * the login page so the two can never disagree again: they did, and the
 * mismatch bounced such a user between /home and /login twice a second.
 */
export function requiresEmailVerification(user: {
  emailVerified: boolean
  providerData: ReadonlyArray<{ providerId: string }>
}): boolean {
  const isOAuthUser = user.providerData.some(
    (p) => p.providerId === 'google.com' || p.providerId === 'github.com'
  )
  return !user.emailVerified && !isOAuthUser
}
