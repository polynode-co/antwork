import { admin } from '@/lib/firebase-admin';

/**
 * The billing fields stamped on a newly provisioned social account.
 *
 * Kept in one place because they must be written identically at eleven creation
 * sites, and because the whole value of `billingState` is that it changes for
 * exactly two reasons — a user connecting, and a user disconnecting. Spreading
 * a literal at each site is how that invariant rots.
 *
 * Spread LAST, so it wins over any partially-built account object:
 *
 *   await adminDb.collection('social_accounts').add({
 *     ownerId: userId,
 *     ...accountData,
 *     ...newAccountBillingFields(),
 *   })
 *
 * `firstConnectedAt` is deliberately separate from `connectedAt`, which every
 * platform rewrites on reconnect and which therefore means "last connected".
 */
export function newAccountBillingFields() {
  return {
    billingState: 'billable' as const,
    firstConnectedAt: admin.firestore.Timestamp.now(),
  };
}

/**
 * The update applied when a user deliberately gives an account back.
 *
 * NOT for token failures. Those set `isActive: false` from ~11 publisher and
 * token modules, and must leave `billingState` alone — the slot is still the
 * user's, the posts still reference the doc, and a reconnect must not look like
 * a new provision.
 */
export function releasedAccountFields() {
  return {
    isActive: false,
    billingState: 'released' as const,
    updatedAt: admin.firestore.Timestamp.now(),
  };
}
