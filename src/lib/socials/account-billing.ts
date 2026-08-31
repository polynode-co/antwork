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
 * The billing fields for an account connected but not yet paid for.
 *
 * `isActive: false` and `pending_payment` together keep it inert: `accountUsable`
 * excludes the state, so nothing can publish from it while it waits, and the
 * nightly `cron/billing-reconcile` releases it if the checkout is never
 * completed and the expiry webhook never arrives.
 *
 * Spread LAST, like its siblings — it must override the `isActive: true` that
 * every platform's own account payload carries.
 */
export function pendingAccountBillingFields() {
  return {
    billingState: 'pending_payment' as const,
    isActive: false,
    firstConnectedAt: admin.firestore.Timestamp.now(),
  };
}

/**
 * Is this document one of the accounts the user is paying for?
 *
 * THE ONE DEFINITION. `countBillableAccounts` applies exactly this predicate,
 * and every connect path asks it the same question, because the alternative is
 * what shipped a free account in prd: the pickers decided "is this new?" by
 * looking at `isActive`, the counter decided it by looking at `billingState`,
 * and a dormant document was an addition to one and a reconnect to the other.
 * A rule with two implementations is a rule with two answers.
 *
 * The two legs mirror the two counting queries:
 *
 *   A. `billingState === 'billable'` — a migrated account, INCLUDING one whose
 *      token has died. `isActive` goes false from ~11 publisher and token
 *      modules when a platform stops accepting a token; that must not vacate a
 *      paid slot, so a reauth of one of these stays free.
 *   B. no `billingState` at all AND `isActive` — an unmigrated document.
 *
 * Everything else is NOT billable: `released` (given back), `abandoned` (paid
 * for, never), `pending_payment` (waiting), and a legacy document that is
 * inactive. Reconnecting any of them ADDS to the billable set, so it is a
 * purchase and goes through `checkSocialAccountLimit` like any other addition.
 */
export function isBillableAccount(
  data: FirebaseFirestore.DocumentData | undefined
): boolean {
  if (!data) return false;
  const state = data.billingState as string | undefined;
  if (state === undefined) return data.isActive === true;
  return state === 'billable';
}

/**
 * The billing fields for an account that ALREADY HAS A DOCUMENT and is being
 * put past the allowance by this connection.
 *
 * The sibling of `pendingAccountBillingFields`, and the fix for a real prd
 * leak: the three pickers applied the pending state only on the `add()` branch,
 * so a user reconnecting a previously-disconnected account past the allowance
 * got `isActive: true` written by the ordinary update and went live for free.
 * The checkout still opened, they closed it, and the account stayed connected —
 * observed once: a third LinkedIn account on a
 * user with no `accountSubscriptionId`.
 *
 * Deliberately does NOT carry `firstConnectedAt`: the document is older than
 * this connection and that field means what it says. It also does not touch the
 * stored tokens — the account is inert while `pending_payment` (`accountUsable`
 * excludes the state) and the webhook activates it the moment payment lands.
 *
 * Spread LAST, over the platform's own account payload, which carries
 * `isActive: true`.
 */
export function parkedAccountBillingFields() {
  return {
    billingState: 'pending_payment' as const,
    isActive: false,
    updatedAt: admin.firestore.Timestamp.now(),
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

/**
 * The update applied when a checkout is never completed.
 *
 * Written here rather than at the two call sites because it is the third
 * transition of the same field, and the whole value of `billingState` is that
 * one module names the states. It has two triggers and one meaning: the
 * `checkout.session.expired` webhook, and the nightly sweep in
 * `cron/billing-reconcile` for the case where that webhook never arrived.
 *
 * DISCARDS THE STORED OAUTH TOKENS. Holding an unpaid user's platform
 * credentials indefinitely is a data-minimisation problem and sits badly
 * against Meta and LinkedIn's terms. The document itself is kept so a later
 * reconnect stitches back to the same id and orphans nothing that referenced
 * it.
 */
export function abandonedAccountFields() {
  return {
    billingState: 'abandoned' as const,
    isActive: false,
    accessToken: admin.firestore.FieldValue.delete(),
    refreshToken: admin.firestore.FieldValue.delete(),
    mainAccessToken: admin.firestore.FieldValue.delete(),
    pendingCheckoutSessionId: admin.firestore.FieldValue.delete(),
    updatedAt: admin.firestore.Timestamp.now(),
  };
}
