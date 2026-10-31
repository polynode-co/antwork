import { getAdminAuth } from '@/lib/firebase-admin';
import { canUsePlatform, isGatedPlatform } from './gated';

/**
 * `canUsePlatform` for a server route that has only the user's id: the email
 * comes from Firebase Auth. A client-link actor (`client:<linkId>`) is never
 * allowed, nor is an id Auth does not know.
 */
export async function canUsePlatformById(platform: string, uid: string | null | undefined): Promise<boolean> {
  if (!isGatedPlatform(platform)) return true;
  if (!uid || uid.startsWith('client:')) return false;
  if (canUsePlatform(platform, { uid })) return true;
  try {
    const { email } = await getAdminAuth().getUser(uid);
    return canUsePlatform(platform, { uid, email });
  } catch {
    // error-reporting: log-only — an unknown uid is simply not allowed
    return false;
  }
}
