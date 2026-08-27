import { NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import {
  createAccountCheckoutSession,
  getLiveAccountSubscription,
  syncAccountQuantity,
} from '@/lib/billing/account-subscription';
import { newAccountBillingFields } from '@/lib/socials/account-billing';
import { captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * The user has gone past their included accounts and is billed per account, so
 * this connection is a purchase rather than a refusal.
 *
 * TWO OUTCOMES, and picking between them is the whole point of this function:
 *
 *  - A card is already on file. Connect the account immediately, adjust the
 *    subscription quantity in the background, and send the user back to the
 *    connections page. No Checkout, no form, no interruption. THIS is the
 *    frictionless property the pricing model was sold on, and its absence was a
 *    real defect: every connection past the allowance opened a fresh Checkout,
 *    so one more account created a SECOND subscription beside the first and
 *    billed the user twice.
 *  - No card yet. Park the account in `pending_payment` and redirect to
 *    Checkout, which bills the first month and starts the subscription. The two
 *    included accounts are the free tier, so anyone reaching this point has
 *    chosen to buy.
 *
 * The pending document is written NOW rather than parked in `oauth_sessions`,
 * whose ten-minute TTL a user looking for their card will blow straight
 * through. `accountUsable` excludes `pending_payment`, so nothing can publish
 * from it while it waits, and the Checkout session's own 24h life is the TTL.
 *
 * Every failure path refuses rather than connecting. An account created without
 * a checkout to resolve it is worse than a connection the user has to retry: it
 * sits unusable, un-billed, and nothing will ever come back for it.
 */
export async function provisionPaidAccount(input: {
  userId: string;
  workspaceId: string;
  platform: string;
  accountFields: Record<string, unknown>;
}): Promise<NextResponse> {
  const connectionsUrl = `${process.env.APP_URL}/workspace/${input.workspaceId}/connections`;
  const refuse = async (reason: string, errorCode: string) => {
    await captureSocialConnectFailed({
      userId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      reason,
    });
    return NextResponse.redirect(`${connectionsUrl}?error=${errorCode}`);
  };

  const adminDb = getAdminDb();

  // Does this user already have a subscription we can simply add a seat to?
  // Throws rather than returning null if Stripe is unreachable, and the catch
  // refuses the connection — routing an uncertain answer into Checkout is what
  // mints the duplicate subscription.
  let live;
  try {
    live = await getLiveAccountSubscription(input.userId);
  } catch (error) {
    await reportServerError(error, 'billing.connect_subscription_lookup', {
      distinctId: input.userId,
    });
    return refuse('account_subscription_lookup_failed', 'account_billing_unavailable');
  }

  if (live) {
    const ref = await adminDb.collection('social_accounts').add({
      ...input.accountFields,
      ownerId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      isActive: true,
      connectedAt: admin.firestore.Timestamp.now(),
      billableSince: admin.firestore.Timestamp.now(),
      ...newAccountBillingFields(),
    });

    try {
      await syncAccountQuantity(input.userId);
    } catch (error) {
      // The account stays connected. Tearing down a working connection because
      // the bill did not move is the wrong trade — `cron/billing-reconcile`
      // recounts Firestore nightly and repairs the quantity with no
      // back-charge, and until then the error is loud because the gap is
      // revenue.
      await reportServerError(error, 'billing.quantity_sync_on_connect', {
        distinctId: input.userId,
        properties: { accountId: ref.id, platform: input.platform },
      });
    }

    return NextResponse.redirect(`${connectionsUrl}?success=account_added_to_subscription`);
  }

  // Only the checkout branch needs this. Looked up here rather than threaded
  // through eleven OAuth callbacks, none of which carry it: they authenticate
  // via the `state` blob, not a session. Deliberately AFTER the subscription
  // check — an emailless user doc is a known shape (MCP-first signups produced
  // them) and one that already has a card on file has no reason to be refused
  // for the sake of a checkout it will never see.
  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()
    ?.email as string | undefined;
  if (!userEmail) {
    return refuse('account_checkout_no_email', 'account_billing_unavailable');
  }

  const ref = await adminDb.collection('social_accounts').add({
    ...input.accountFields,
    ownerId: input.userId,
    workspaceId: input.workspaceId,
    platform: input.platform,
    isActive: false,
    billingState: 'pending_payment',
    connectedAt: admin.firestore.Timestamp.now(),
    firstConnectedAt: admin.firestore.Timestamp.now(),
  });

  try {
    const { url, sessionId } = await createAccountCheckoutSession({
      userId: input.userId,
      userEmail,
      pendingAccountIds: [ref.id],
      workspaceId: input.workspaceId,
    });
    await ref.update({ pendingCheckoutSessionId: sessionId });
    return NextResponse.redirect(url);
  } catch (error) {
    // Drop the row rather than leave an account nobody will ever resolve.
    await ref.delete();
    await reportServerError(error, 'billing.account_checkout_create', {
      distinctId: input.userId,
    });
    return refuse('account_checkout_unavailable', 'account_billing_unavailable');
  }
}

/**
 * Raised where the account payload is in scope, so a handler further out can
 * open a checkout without the payload having to travel through module state.
 *
 * Threads needs this: its limit check runs inside `saveThreadsAccount` and
 * propagates to the route's outer handler, which has no access to the account
 * being built. Stashing it in a module-scoped variable would be shared across
 * concurrent requests on the same instance — one user's connection could be
 * billed onto another's checkout.
 */
export class AccountCheckoutNeeded extends Error {
  readonly accountFields: Record<string, unknown>;

  constructor(accountFields: Record<string, unknown>) {
    super('This connection is beyond the included accounts and needs a payment method.');
    this.name = 'AccountCheckoutNeeded';
    this.accountFields = accountFields;
  }
}

/**
 * What a select page should do about a selection that crossed the allowance.
 *
 * A tri-state, not a nullable URL. The old `string | null` could not express
 * "already handled, no card needed", which is exactly the case that was
 * missing: a user with a subscription was sent to Checkout anyway and got a
 * second one.
 */
export type SelectionBillingOutcome =
  | { outcome: 'checkout'; url: string; sessionId: string }
  | { outcome: 'activated'; quantity: number | null }
  | { outcome: 'failed' };

/**
 * Resolve a picker selection that goes past the included accounts.
 *
 * The accounts ARE parked by the caller before this runs. An earlier version
 * left them unwritten so the user re-picked after paying, which threw away a
 * deliberate selection to save a state the webhook already knows how to
 * activate. They are inert while pending: `accountUsable` excludes
 * `pending_payment`.
 *
 * With a card already on file this activates them here and now — the same
 * transition `activatePendingAccounts` performs on the webhook, because the
 * outcome is identical and only the trigger differs.
 */
export async function resolveSelectionBilling(input: {
  userId: string;
  workspaceId: string;
  platform: string;
  pendingAccountIds: string[];
}): Promise<SelectionBillingOutcome> {
  const adminDb = getAdminDb();

  let live;
  try {
    live = await getLiveAccountSubscription(input.userId);
  } catch (error) {
    await reportServerError(error, 'billing.selection_subscription_lookup', {
      distinctId: input.userId,
    });
    return { outcome: 'failed' };
  }

  if (live) {
    await Promise.all(
      input.pendingAccountIds.map((id) =>
        adminDb.collection('social_accounts').doc(id).update({
          billingState: 'billable',
          isActive: true,
          billableSince: admin.firestore.Timestamp.now(),
          pendingCheckoutSessionId: admin.firestore.FieldValue.delete(),
          updatedAt: admin.firestore.Timestamp.now(),
        })
      )
    );

    try {
      const result = await syncAccountQuantity(input.userId);
      return {
        outcome: 'activated',
        quantity: result.changed ? result.to : (result.quantity ?? null),
      };
    } catch (error) {
      // Connected but possibly under-billed; `cron/billing-reconcile` repairs
      // it nightly. See the same trade in `provisionPaidAccount`.
      await reportServerError(error, 'billing.quantity_sync_on_selection', {
        distinctId: input.userId,
        properties: { platform: input.platform, count: input.pendingAccountIds.length },
      });
      return { outcome: 'activated', quantity: null };
    }
  }

  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()?.email as
    | string
    | undefined;
  if (!userEmail) return { outcome: 'failed' };

  try {
    const { url, sessionId } = await createAccountCheckoutSession({
      userId: input.userId,
      userEmail,
      pendingAccountIds: input.pendingAccountIds,
      workspaceId: input.workspaceId,
    });
    return { outcome: 'checkout', url, sessionId };
  } catch (error) {
    await reportServerError(error, 'billing.selection_checkout_create', {
      distinctId: input.userId,
    });
    return { outcome: 'failed' };
  }
}
