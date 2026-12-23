import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { accountPostCacheRefs } from '@/lib/platforms/account-post-caches';
import { ACCOUNT_SNAPSHOTS } from '@/lib/metrics/follower-snapshots';
import { COMMENT_CACHE_COLLECTION } from '@/lib/comments/cache';
import { isGivenBackAccount } from '@/lib/socials/billable-account';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { deleteStoredProfilePicture, deleteUnusedPickerPictures } from '@/lib/socials/picker-pictures';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { syncAccountQuantity } from '@/lib/billing/account-subscription';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { reportServerError } from '@/lib/server-error-reporting';
import {
  META_PLATFORMS,
  findMetaUserAccounts,
  isNewerThanNotice,
  type MetaPlatform,
} from '@/lib/meta/find-meta-user-accounts';
import type { MetaApp, MetaNotice } from '@/lib/meta/signed-request';
import { hashMetaUserId, reportUnmatchedDeletion } from '@/lib/meta/unmatched-notice';
import { generateMetaConfirmationCode } from '@/lib/deletion-confirmation-code';

const BATCH = 400;

export interface MetaDeletionResult {
  confirmationCode: string;
  /** `no_match`: nothing stored could be tied to the user, so nothing was deleted. */
  status: 'completed' | 'no_match';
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

/** The app an account-picker session was opened through. */
function sessionApp(data: FirebaseFirestore.DocumentData): MetaApp {
  if (data.platform === 'instagram' && data.loginType === 'unified') return 'facebook';
  return data.platform as MetaApp;
}

/**
 * The account picker's sessions hold the id and Page tokens for ten minutes;
 * the id can sit inside `accounts[]`, which no query reaches. The pictures
 * stored for accounts that were offered but left unselected go with it.
 */
async function deletePickerSessions(notice: MetaNotice): Promise<number> {
  const sessions = await getAdminDb().collection('oauth_sessions').where('platform', 'in', [...META_PLATFORMS]).get();
  let deleted = 0;
  for (const session of sessions.docs) {
    const data = session.data();
    if (!notice.apps.includes(sessionApp(data)) || isNewerThanNotice(data.createdAt, notice)) continue;
    if (!JSON.stringify(data).includes(`"${notice.userId}"`)) continue;
    const offered = (Array.isArray(data.accounts) ? data.accounts : [])
      .map((account: { id?: unknown } | null) => account?.id)
      .filter((id: unknown): id is string => typeof id === 'string' && id !== '');
    if (typeof data.workspaceId === 'string') {
      await deleteUnusedPickerPictures(data.workspaceId, String(data.platform), offered);
    }
    await session.ref.delete();
    deleted += 1;
  }
  return deleted;
}

/**
 * Delete one connection and what hangs off it, the document itself last: until
 * everything else is gone it is what lets a repeated notice find the rest.
 */
async function deleteAccount(doc: FirebaseFirestore.QueryDocumentSnapshot): Promise<void> {
  const db = getAdminDb();
  const data = doc.data();
  // While the document still exists: the webhook reads it, and the
  // unschedule looks posts up by it.
  if (!isGivenBackAccount(data)) {
    await emitAccountEvent('account.disconnected', doc.id, data.workspaceId || null);
  }
  await draftScheduledPostsForAccount(doc.id, typeof data.ownerId === 'string' ? data.ownerId : '');

  const [followerSnaps, commentCaches] = await Promise.all([
    db.collection(ACCOUNT_SNAPSHOTS).where('accountId', '==', doc.id).select().get(),
    db.collection(COMMENT_CACHE_COLLECTION).where('accountId', '==', doc.id).select().get(),
  ]);
  await deleteRefs([
    ...accountPostCacheRefs<FirebaseFirestore.DocumentReference>(db, doc.id),
    ...followerSnaps.docs.map((d) => d.ref),
    ...commentCaches.docs.map((d) => d.ref),
  ]);
  if (data.workspaceId && data.accountId) {
    await deleteStoredProfilePicture(String(data.workspaceId), String(data.platform), String(data.accountId));
  }
  await doc.ref.delete();
}

/**
 * What follows a removed connection: hosts re-read the account list, and
 * billing drops the seat. Best-effort, as on a disconnect: the data is gone
 * either way, and `cron/billing-reconcile` repairs any drift.
 */
async function settleRemovedAccounts(removed: FirebaseFirestore.QueryDocumentSnapshot[]): Promise<void> {
  const db = getAdminDb();
  const valuesOf = (field: string) =>
    new Set(removed.map((doc) => doc.get(field)).filter((v): v is string => typeof v === 'string' && v !== ''));
  for (const workspaceId of valuesOf('workspaceId')) {
    try {
      const ref = db.collection('workspaces').doc(workspaceId);
      if ((await ref.get()).exists) await ref.update({ connectionsModifiedAt: Timestamp.now() });
    } catch (error) {
      await reportServerError(error, 'socials.meta_deletion.stamp_workspace');
    }
  }
  for (const ownerId of valuesOf('ownerId')) {
    try {
      await syncAccountQuantity(ownerId);
      await enforcePlanAccountLimit(ownerId);
    } catch (error) {
      await reportServerError(error, 'billing.sync_on_meta_deletion', { distinctId: ownerId });
    }
  }
}

/**
 * Delete what Antwork holds for the user a Meta notice names, and record it.
 *
 * Per matched connection: the `social_accounts` document (ids, name, handle,
 * tokens), its cached posts, follower snapshots, cached comments and stored
 * profile picture; and any account-picker session carrying the id. Posts stay,
 * as the workspace's own writing, with the platform's post id and link they
 * were published under. Those still scheduled go back to draft first, which
 * cancels their Cloud Tasks.
 *
 * The `dataDeletionRequests` record holds a SHA-256 of the id, never the id,
 * and is written `pending` before anything is deleted so a failure leaves a
 * trace (`failed`) the status page can show. A notice that matches nothing
 * ends as `no_match`, never `completed`: some connections cannot be tied to a
 * person (`find-meta-user-accounts.ts`), so finding none is not proof that
 * none exists. The maintainer is told, and the status page says how to ask.
 */
export async function deleteMetaUserData(notice: MetaNotice): Promise<MetaDeletionResult> {
  const confirmationCode = generateMetaConfirmationCode();
  const requestRef = getAdminDb().collection('dataDeletionRequests').doc(confirmationCode);
  await requestRef.set({
    confirmationCode,
    source: 'meta-callback',
    platformUserIdSha256: hashMetaUserId(notice.userId),
    requestedAt: Timestamp.now(),
    status: 'pending',
  });

  try {
    const { accounts, newer } = await findMetaUserAccounts(notice);
    const deletedSessions = await deletePickerSessions(notice);

    const removed: FirebaseFirestore.QueryDocumentSnapshot[] = [];
    try {
      for (const doc of accounts) {
        await deleteAccount(doc);
        removed.push(doc);
      }
    } finally {
      // Also when a later connection failed: a repeat no longer finds these.
      await settleRemovedAccounts(removed);
    }

    const deletedPlatforms = [...new Set(accounts.map((d) => d.get('platform') as MetaPlatform))];
    const status = accounts.length + deletedSessions > 0 ? 'completed' : 'no_match';
    await requestRef.update({
      status,
      completedAt: Timestamp.now(),
      deletedAccountsCount: accounts.length,
      deletedPlatforms,
      ...(deletedPlatforms.length === 1 ? { platform: deletedPlatforms[0] } : {}),
    });
    if (status === 'no_match') await reportUnmatchedDeletion(notice, confirmationCode, newer);
    return { confirmationCode, status, deletedAccounts: accounts.length, deletedPlatforms };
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
