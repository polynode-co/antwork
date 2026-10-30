import { Timestamp, FieldValue } from 'firebase-admin/firestore';


/**
 * Re-exported so server code keeps one import for "the billing rules", but
 * DEFINED in a module with no `firebase-admin` import, because the picker asks
 * the same question in the browser and cannot bundle the admin SDK. One rule,
 * one definition, both runtimes.
 */
export { isBillableAccount } from '@/lib/socials/billable-account';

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
    firstConnectedAt: Timestamp.now(),
  };
}

/**
 * The billing fields for a reconnect that the allowance check let through for
 * free.
 *
 * The update branch of every connect path used to write the platform payload
 * and nothing else, so a document the user had released, or abandoned a
 * checkout on, came back with `isActive: true` and its old `billingState`.
 * `abandoned` then refused to publish ("payment was never completed") on an
 * account the user had just connected inside their free allowance, and
 * `released` published while occupying no slot.
 *
 * Only for the free path: `gateReconnect` / `reconnectRequiresPayment` has
 * already said this connection fits, and a payable one is written by
 * `provisionPaidAccount` or parked with `parkedAccountBillingFields` instead.
 * Writing `billable` onto an account that was already billable is a no-op.
 */
export function reconnectedAccountBillingFields() {
  return {
    billingState: 'billable' as const,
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
    firstConnectedAt: Timestamp.now(),
  };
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
    updatedAt: Timestamp.now(),
  };
}

/**
 * The update applied when a user deliberately gives an account back.
 *
 * NOT for token failures. Those set `isActive: false` from ~11 publisher and
 * token modules, and must leave `billingState` alone — the slot is still the
 * user's, the posts still reference the doc, and a reconnect must not look like
 * a new provision.
 *
 * DISCARDS THE STORED OAUTH TOKENS, as an abandoned checkout does. Nothing reads
 * a released account's tokens: publish, metrics, token refresh, health checks,
 * comments and post fetches all skip `isActive: false`. The one exception was
 * deleting a published post from the platform after disconnecting, which now
 * fails as "could not delete on the platform". Tokens should not outlive the
 * connection.
 */
export function releasedAccountFields() {
  return {
    isActive: false,
    billingState: 'released' as const,
    accessToken: FieldValue.delete(),
    refreshToken: FieldValue.delete(),
    mainAccessToken: FieldValue.delete(),
    updatedAt: Timestamp.now(),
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
    accessToken: FieldValue.delete(),
    refreshToken: FieldValue.delete(),
    mainAccessToken: FieldValue.delete(),
    pendingCheckoutSessionId: FieldValue.delete(),
    updatedAt: Timestamp.now(),
  };
}

/**
 * Above the Free/Pro plan's account limit: a trial ended or Pro was cancelled.
 * Keeps the tokens, so upgrading brings the account straight back, and stops
 * it publishing (the publish route refuses `paused`).
 */
export function pausedAccountBillingFields() {
  return {
    billingState: 'paused' as const,
    isActive: false,
    pausedAt: Timestamp.now(),
  };
}

/** A paused account brought back once the plan has room for it. */
export function unpausedAccountBillingFields() {
  return {
    billingState: 'billable' as const,
    isActive: true,
    pausedAt: FieldValue.delete(),
  };
}
