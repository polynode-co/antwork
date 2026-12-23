import { getAdminDb } from '@/lib/firebase-admin';
import { usesInstagramGraph } from '@/lib/platforms/instagram/graph-host';
import type { SocialAccount } from '@/types/database';
import type { MetaApp, MetaNotice } from '@/lib/meta/signed-request';

export const META_PLATFORMS = ['facebook', 'instagram', 'threads'] as const;
export type MetaPlatform = (typeof META_PLATFORMS)[number];

/**
 * How a connection is tied to a Meta user: `appScopedUserId` is the person who
 * connected (one Facebook user can be behind many Pages), `accountId` the
 * Page / Instagram / Threads id on connections saved before that field, and
 * `facebookPageId` an Instagram account connected through a Page.
 *
 * A Unified Login connection stores no `appScopedUserId`: its token is a
 * system user's, and Meta answers no id for the person who connected. A notice
 * therefore cannot find it, which is why "nothing matched" is its own outcome
 * and never a completed deletion.
 */
const MATCH_FIELDS = ['appScopedUserId', 'accountId', 'facebookPageId'] as const;

/** The Meta app a connection was made through, or null when it is not a Meta connection. */
export function metaAppOf(data: { platform?: unknown; loginType?: unknown }): MetaApp | null {
  if (data.platform === 'facebook' || data.platform === 'threads') return data.platform;
  if (data.platform !== 'instagram') return null;
  // Only Instagram Login runs on the Instagram app; Unified Login and the old Page-linked connect are the Facebook app's.
  return usesInstagramGraph(data as Pick<SocialAccount, 'loginType'>) ? 'instagram' : 'facebook';
}

/** A stored time in whole seconds, the precision of `issued_at`. */
export function storedSeconds(value: unknown): number | null {
  const time = value as { toMillis?: () => number; getTime?: () => number } | null | undefined;
  const millis = time?.toMillis?.() ?? time?.getTime?.();
  return typeof millis === 'number' && Number.isFinite(millis) ? Math.floor(millis / 1000) : null;
}

/** Whether something stored at `value` came after the notice was issued, so the notice is not about it. */
export function isNewerThanNotice(value: unknown, notice: Pick<MetaNotice, 'issuedAt'>): boolean {
  const at = storedSeconds(value);
  return at !== null && notice.issuedAt !== null && at > notice.issuedAt;
}

export interface MetaUserAccounts {
  accounts: FirebaseFirestore.QueryDocumentSnapshot[];
  /** Connections of the same user made after the notice was issued: left alone. */
  newer: number;
}

/** Every connection, connected or disconnected, that a notice is about. */
export async function findMetaUserAccounts(notice: MetaNotice): Promise<MetaUserAccounts> {
  const db = getAdminDb();
  const accounts = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  const newer = new Set<string>();
  for (const field of MATCH_FIELDS) {
    const snap = await db.collection('social_accounts').where(field, '==', notice.userId).get();
    for (const doc of snap.docs) {
      const app = metaAppOf(doc.data());
      if (!app || !notice.apps.includes(app)) continue;
      // A late or repeated notice must not reach a connection the person made since.
      if (isNewerThanNotice(doc.get('connectedAt'), notice)) newer.add(doc.id);
      else accounts.set(doc.id, doc);
    }
  }
  return { accounts: [...accounts.values()], newer: newer.size };
}
