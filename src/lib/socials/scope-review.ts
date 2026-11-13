import { ACCESS_LISTS } from '@/lib/access-lists';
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
// From env (access-lists.ts).
export const SCOPE_REVIEW_USER_IDS: ReadonlySet<string> = new Set(ACCESS_LISTS.scopeReviewUids);

/** Whether a user is asked for a scope the app does not ask everyone for. */
export function inScopeReview(userId: string | null | undefined): boolean {
  return !!userId && SCOPE_REVIEW_USER_IDS.has(userId);
}
