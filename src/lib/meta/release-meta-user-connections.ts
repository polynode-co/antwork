import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { findMetaUserAccounts } from '@/lib/meta/find-meta-user-accounts';
import type { MetaNotice } from '@/lib/meta/signed-request';
import { reportUnmatchedDeauthorize } from '@/lib/meta/unmatched-notice';
import { abandonedAccountFields, releasedAccountFields } from '@/lib/socials/account-billing';
import { isGivenBackAccount, isPendingPaymentAccount } from '@/lib/socials/billable-account';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { syncAccountQuantity, type QuantitySyncResult } from '@/lib/billing/account-subscription';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { captureSocialAccountDisconnected } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * Disconnect one connection. One already given back is not released twice and
 * emits nothing, but its cleanup runs again: an earlier notice, or the user's
 * own disconnect, may have stopped between the release and the rest.
 */
async function releaseConnection(doc: FirebaseFirestore.QueryDocumentSnapshot): Promise<boolean> {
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

/**
 * Disconnect every connection behind the user a Meta notice names, the way the
 * user's own disconnect does (`socials/[accountId]/disconnect`).
 *
 * For when someone removes Antwork from their Facebook, Instagram or Threads
 * account without asking for deletion: the tokens are dead, so they are
 * dropped and the account stops being a publish target, but the document, its
 * posts and its history stay, and a reconnect picks them up. Scheduled posts
 * go back to draft so they do not fail one by one at their slots.
 *
 * One connection failing does not stop the others; the first error is thrown
 * once all were tried. A notice that matches nothing tells the maintainer.
 * Returns how many connections this call released.
 */
export async function releaseMetaUserConnections(notice: MetaNotice): Promise<number> {
  const { accounts, newer } = await findMetaUserAccounts(notice);
  if (accounts.length === 0 && newer === 0) await reportUnmatchedDeauthorize(notice);

  let released = 0;
  const errors: unknown[] = [];
  for (const doc of accounts) {
    try {
      if (await releaseConnection(doc)) released += 1;
    } catch (error) {
      // error-reporting: log-only — kept and rethrown below, where the route reports it.
      errors.push(error);
    }
  }
  if (errors.length > 0) throw errors[0];
  return released;
}
