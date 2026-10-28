/**
 * The people who are asked for a permission the app does not ask everyone for.
 *
 * A scope a platform has not opened to the app is grantable only to people
 * with a role on the developer app (TikTok: sandbox/target users; Google: test
 * users), and asking anyone else for it breaks the consent screen for them. So
 * such scopes are requested only for these accounts.
 *
 * Used by `tiktok-scopes.ts`, `meta-comments-scopes.ts` and `youtube-scopes.ts`.
 */
export const SCOPE_REVIEW_USER_IDS: ReadonlySet<string> = new Set([
  'RedactedUid03000000000000000', // review-account@example.test (platform reviewers)
  'RedactedUid05000000000000000', // tester-1@example.com
  'RedactedUid06000000000000000', // iker.gonzalez@antwork.io
]);

/** Whether a user is asked for a scope the app does not ask everyone for. */
export function inScopeReview(userId: string | null | undefined): boolean {
  return !!userId && SCOPE_REVIEW_USER_IDS.has(userId);
}
