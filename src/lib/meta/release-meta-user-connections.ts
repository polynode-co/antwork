import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { findMetaUserAccounts } from '@/lib/meta/find-meta-user-accounts';
import { abandonedAccountFields, releasedAccountFields } from '@/lib/socials/account-billing';
import { isGivenBackAccount, isPendingPaymentAccount } from '@/lib/socials/billable-account';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { syncAccountQuantity, type QuantitySyncResult } from '@/lib/billing/account-subscription';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { captureSocialAccountDisconnected } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Disconnect every connection behind one Meta app-scoped user, the way the
 * user's own disconnect does (`socials/[accountId]/disconnect`).
 *
 * For when someone removes Antwork from their Facebook, Instagram or Threads
 * account without asking for deletion: the tokens are dead, so they are
 * dropped and the account stops being a publish target, but the document, its
 * posts and its history stay, and a reconnect picks them up. Scheduled posts
 * go back to draft so they do not fail one by one at their slots.
 *
 * Returns how many connections were released by this call; one already given
 * back is left as it is.
 */
export async function releaseMetaUserConnections(platformUserId: string): Promise<number> {
  const db = getAdminDb();
  const accounts = await findMetaUserAccounts(platformUserId);

  let released = 0;
  for (const doc of accounts) {
    const data = doc.data();
    if (isGivenBackAccount(data)) continue;
    const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
    const workspaceId = typeof data.workspaceId === 'string' ? data.workspaceId : '';

    // A checkout never completed is abandoned, not released: the same fact
    // the expiry webhook records.
    await doc.ref.update(isPendingPaymentAccount(data) ? abandonedAccountFields() : releasedAccountFields());
    released += 1;
    await emitAccountEvent('account.disconnected', doc.id, workspaceId || null);

    let movedToDraft = 0;
    try {
      movedToDraft = await draftScheduledPostsForAccount(doc.id, ownerId);
    } catch (error) {
      await reportServerError(error, 'socials.meta_deauthorize.find_scheduled', { distinctId: ownerId || undefined });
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
        await reportServerError(error, 'billing.sync_on_meta_deauthorize', { distinctId: ownerId });
      }
    }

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
  return released;
}
