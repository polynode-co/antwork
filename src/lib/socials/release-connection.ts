import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { abandonedAccountFields, releasedAccountFields } from '@/lib/socials/account-billing';
import { isGivenBackAccount, isPendingPaymentAccount } from '@/lib/socials/billable-account';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { syncAccountQuantity, type QuantitySyncResult } from '@/lib/billing/account-subscription';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { captureSocialAccountDisconnected } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Disconnect one connection without its user clicking Disconnect. One already
 * given back is not released twice and emits nothing, but its cleanup runs
 * again: an earlier call, or the user's own disconnect, may have stopped
 * between the release and the rest.
 *
 * `scope` names the caller in the error reports (`socials.<scope>.…`).
 */
export async function releaseConnection(
  doc: Pick<FirebaseFirestore.QueryDocumentSnapshot, 'id' | 'ref' | 'data'>,
  scope: 'meta_deauthorize' | 'youtube_deletion',
): Promise<boolean> {
  const db = getAdminDb();
  const data = doc.data();
  const alreadyReleased = isGivenBackAccount(data);
  const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
  const workspaceId = typeof data.workspaceId === 'string' ? data.workspaceId : '';

  if (!alreadyReleased) {
    // A checkout never completed is abandoned, not released: the same fact
    // the expiry webhook records.
    await doc.ref.update(isPendingPaymentAccount(data) ? abandonedAccountFields() : releasedAccountFields());
    await emitAccountEvent('account.disconnected', doc.id, workspaceId || null);
  }

  let movedToDraft = 0;
  try {
    movedToDraft = await draftScheduledPostsForAccount(doc.id, ownerId);
  } catch (error) {
    await reportServerError(error, `socials.${scope}.find_scheduled`, { distinctId: ownerId || undefined });
  }

  if (workspaceId) {
    const workspace = db.collection('workspaces').doc(workspaceId);
    if ((await workspace.get()).exists) await workspace.update({ connectionsModifiedAt: Timestamp.now() });
  }

  // Best-effort, as on a disconnect: Firestore is the source of truth and
  // `cron/billing-reconcile` repairs any drift.
  let sync: QuantitySyncResult | undefined;
  if (ownerId) {
    try {
      sync = await syncAccountQuantity(ownerId);
      await enforcePlanAccountLimit(ownerId);
    } catch (error) {
      await reportServerError(error, `billing.sync_on_${scope}`, { distinctId: ownerId });
    }
  }

  if (!alreadyReleased) {
    await captureSocialAccountDisconnected({
      userId: ownerId || null,
      platform: typeof data.platform === 'string' ? data.platform : null,
      workspaceId: workspaceId || null,
      releasedASeat: sync?.changed ?? false,
      quantityFrom: sync?.changed ? sync.from : null,
      quantityTo: sync?.changed ? sync.to : null,
      billableAccounts: sync?.billable ?? null,
      alreadyReleased: false,
      movedToDraft,
    });
  }
  return !alreadyReleased;
}
