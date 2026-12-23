import { getAdminDb } from '@/lib/firebase-admin';

export const META_PLATFORMS = ['facebook', 'instagram', 'threads'] as const;
export type MetaPlatform = (typeof META_PLATFORMS)[number];

/**
 * How a connection is tied to a Meta user: `appScopedUserId` is the person who
 * connected (one Facebook user can be behind many Pages), `accountId` the
 * Page / Instagram / Threads id on connections saved before that field, and
 * `facebookPageId` an Instagram account connected through a Page.
 */
const MATCH_FIELDS = ['appScopedUserId', 'accountId', 'facebookPageId'] as const;

/** Every Meta connection, connected or disconnected, behind one app-scoped user id. */
export async function findMetaUserAccounts(
  platformUserId: string,
): Promise<FirebaseFirestore.QueryDocumentSnapshot[]> {
  const db = getAdminDb();
  const accounts = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const field of MATCH_FIELDS) {
    const snap = await db.collection('social_accounts').where(field, '==', platformUserId).get();
    for (const doc of snap.docs) {
      if ((META_PLATFORMS as readonly string[]).includes(doc.get('platform'))) accounts.set(doc.id, doc);
    }
  }
  return [...accounts.values()];
}
