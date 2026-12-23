import crypto from 'crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb, getAdminStorage } from '@/lib/firebase-admin';
import { accountPostCacheRefs } from '@/lib/platforms/account-post-caches';
import { ACCOUNT_SNAPSHOTS } from '@/lib/metrics/follower-snapshots';
import { COMMENT_CACHE_COLLECTION } from '@/lib/comments/cache';
import { getSocialProfileImagePath } from '@/lib/storage-admin';
import { isGivenBackAccount } from '@/lib/socials/billable-account';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { syncAccountQuantity } from '@/lib/billing/account-subscription';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { reportServerError } from '@/lib/server-error-reporting';
import { generateDeletionConfirmationCode } from '@/lib/deletion-confirmation-code';

const META_PLATFORMS = ['facebook', 'instagram', 'threads'] as const;
type MetaPlatform = (typeof META_PLATFORMS)[number];

/**
 * How a connection is tied to a Meta user: `appScopedUserId` is the person who
 * connected (one Facebook user can be behind many Pages), `accountId` the
 * Page / Instagram / Threads id on connections saved before that field, and
 * `facebookPageId` an Instagram account connected through a Page.
 */
const MATCH_FIELDS = ['appScopedUserId', 'accountId', 'facebookPageId'] as const;
const BATCH = 400;

export interface MetaDeletionResult {
  confirmationCode: string;
  deletedAccounts: number;
  deletedPlatforms: MetaPlatform[];
}

async function deleteRefs(refs: FirebaseFirestore.DocumentReference[]): Promise<void> {
  const db = getAdminDb();
  for (let i = 0; i < refs.length; i += BATCH) {
    const batch = db.batch();
    for (const ref of refs.slice(i, i + BATCH)) batch.delete(ref);
    await batch.commit();
  }
}

/**
 * Delete what Antwork holds for one Meta app-scoped user, and record it.
 *
 * Per matched connection: the `social_accounts` document (ids, name, handle,
 * tokens), its cached posts, follower snapshots, cached comments and stored
 * profile picture; and any account-picker session carrying the id. Posts stay:
 * they are the workspace's own writing, and with the connection gone nothing
 * on them resolves to a person on Meta. Those still scheduled go back to draft
 * first, which cancels their Cloud Tasks.
 *
 * The `dataDeletionRequests` record holds a SHA-256 of the id, never the id,
 * and is written `pending` before anything is deleted so a failure leaves a
 * trace (`failed`) the status page can show.
 */
export async function deleteMetaUserData(platformUserId: string): Promise<MetaDeletionResult> {
  const db = getAdminDb();
  const confirmationCode = generateDeletionConfirmationCode('meta');
  const requestRef = db.collection('dataDeletionRequests').doc(confirmationCode);
  await requestRef.set({
    confirmationCode,
    source: 'meta-callback',
    platformUserIdSha256: crypto.createHash('sha256').update(platformUserId).digest('hex'),
    requestedAt: Timestamp.now(),
    status: 'pending',
  });

  try {
    const accounts = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const field of MATCH_FIELDS) {
      const snap = await db.collection('social_accounts').where(field, '==', platformUserId).get();
      for (const doc of snap.docs) {
        if ((META_PLATFORMS as readonly string[]).includes(doc.get('platform'))) accounts.set(doc.id, doc);
      }
    }

    const owners = new Set<string>();
    const workspaces = new Set<string>();
    for (const doc of accounts.values()) {
      const data = doc.data();
      const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
      const workspaceId = typeof data.workspaceId === 'string' ? data.workspaceId : '';

      // While the document still exists: the webhook reads it, and the
      // unschedule looks posts up by it.
      if (!isGivenBackAccount(data)) {
        await emitAccountEvent('account.disconnected', doc.id, workspaceId || null);
      }
      await draftScheduledPostsForAccount(doc.id, ownerId);

      const [followerSnaps, commentCaches] = await Promise.all([
        db.collection(ACCOUNT_SNAPSHOTS).where('accountId', '==', doc.id).select().get(),
        db.collection(COMMENT_CACHE_COLLECTION).where('accountId', '==', doc.id).select().get(),
      ]);
      await deleteRefs([
        ...accountPostCacheRefs<FirebaseFirestore.DocumentReference>(db, doc.id),
        ...followerSnaps.docs.map((d) => d.ref),
        ...commentCaches.docs.map((d) => d.ref),
        doc.ref,
      ]);

      if (workspaceId && data.accountId) {
        await getAdminStorage()
          .bucket()
          .file(getSocialProfileImagePath(workspaceId, String(data.platform), String(data.accountId)))
          .delete({ ignoreNotFound: true });
      }
      if (ownerId) owners.add(ownerId);
      if (workspaceId) workspaces.add(workspaceId);
    }

    // The account picker's sessions hold the id and Page tokens for ten
    // minutes; the id can sit inside `accounts[]`, which no query reaches.
    const sessions = await db.collection('oauth_sessions').where('platform', 'in', [...META_PLATFORMS]).get();
    await deleteRefs(
      sessions.docs.filter((d) => JSON.stringify(d.data()).includes(`"${platformUserId}"`)).map((d) => d.ref),
    );

    for (const workspaceId of workspaces) {
      const ref = db.collection('workspaces').doc(workspaceId);
      if ((await ref.get()).exists) await ref.update({ connectionsModifiedAt: Timestamp.now() });
    }

    // Best-effort, as on a disconnect: the data is gone either way, and
    // `cron/billing-reconcile` repairs any drift.
    for (const ownerId of owners) {
      try {
        await syncAccountQuantity(ownerId);
        await enforcePlanAccountLimit(ownerId);
      } catch (error) {
        await reportServerError(error, 'billing.sync_on_meta_deletion', { distinctId: ownerId });
      }
    }

    const deletedPlatforms = [...new Set([...accounts.values()].map((d) => d.get('platform') as MetaPlatform))];
    await requestRef.update({
      status: 'completed',
      completedAt: Timestamp.now(),
      deletedAccountsCount: accounts.size,
      deletedPlatforms,
      ...(deletedPlatforms.length === 1 ? { platform: deletedPlatforms[0] } : {}),
    });
    return { confirmationCode, deletedAccounts: accounts.size, deletedPlatforms };
  } catch (error) {
    try {
      await requestRef.update({ status: 'failed' });
    } catch (markError) {
      // error-reporting: log-only — bookkeeping for a failure rethrown below, which the route reports.
      console.error('[meta deletion] could not mark the request failed:', markError);
    }
    throw error;
  }
}
