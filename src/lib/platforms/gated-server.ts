import { getAdminAuth } from '@/lib/firebase-admin';
import { ACCESS_LISTS } from '@/lib/access-lists';
import { inScopeReview } from '@/lib/socials/scope-review';
import { isGatedPlatform } from './gated';

/**
 * Who may use a gated platform, by sign-in email. Add a tester to
 * `access_lists` in the infrastructure repo (and as a test user on the platform's
 * side, e.g. the Google consent screen). Server only (#2891): the browser gets
 * the outcome as `AccessFlags.gatedPlatforms`.
 *
 * The accounts in `scope-review.ts` are allowed by id as well.
 */
export const GATED_PLATFORM_TESTER_EMAILS: ReadonlySet<string> = new Set(ACCESS_LISTS.gatedTesterEmails);

/** Whether this user may see and connect the platform. */
export function canUsePlatformForUser(
  platform: string,
  user: { uid?: string | null; email?: string | null } | null | undefined
): boolean {
  if (!isGatedPlatform(platform)) return true;
  if (!user) return false;
  if (inScopeReview(user.uid)) return true;
  return !!user.email && GATED_PLATFORM_TESTER_EMAILS.has(user.email.trim().toLowerCase());
}

/**
 * `canUsePlatformForUser` for a server route that has only the user's id: the
 * email comes from Firebase Auth. A client-link actor (`client:<linkId>`) is
 * never allowed, nor is an id Auth does not know.
 */
export async function canUsePlatformById(platform: string, uid: string | null | undefined): Promise<boolean> {
  if (!isGatedPlatform(platform)) return true;
  if (!uid || uid.startsWith('client:')) return false;
  if (canUsePlatformForUser(platform, { uid })) return true;
  try {
    const { email } = await getAdminAuth().getUser(uid);
    return canUsePlatformForUser(platform, { uid, email });
  } catch {
    // error-reporting: log-only — an unknown uid is simply not allowed
    return false;
  }
}
