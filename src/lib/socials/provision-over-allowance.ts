import { NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { createAccountCheckoutSession } from '@/lib/billing/account-subscription';
import { captureSocialConnectFailed } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';

/**
 * The user has gone past their included accounts and is billed per account, so
 * this connection is a purchase rather than a refusal.
 *
 * Parks the account in `pending_payment` and answers with a redirect to Stripe
 * Checkout. The document is written NOW rather than parked in `oauth_sessions`,
 * whose ten-minute TTL a user looking for their card will blow straight
 * through. `accountUsable` excludes `pending_payment`, so nothing can publish
 * from it while it waits, and the Checkout session's own 24h life is the TTL.
 *
 * Every failure path here refuses rather than connecting. An account created
 * without a checkout to resolve it is worse than a connection the user has to
 * retry: it sits unusable, un-billed, and nothing will ever come back for it.
 */
export async function redirectToAccountCheckout(input: {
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

  // Looked up here rather than threaded through eleven OAuth callbacks, none of
  // which carry it: they authenticate via the `state` blob, not a session.
  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()
    ?.email as string | undefined;
  if (!userEmail) {
    // Checkout needs an email to create or match the Stripe customer. An
    // emailless user doc is a known shape here — MCP-first signups produced
    // them — so this refuses cleanly rather than throwing.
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
 * A checkout URL for a select page, which answers a fetch rather than a
 * navigation.
 *
 * The accounts ARE parked by the caller before this runs. An earlier version
 * left them unwritten so the user re-picked after paying, which threw away a
 * deliberate selection to save a state the webhook already knows how to
 * activate. They are inert while pending: `accountUsable` excludes
 * `pending_payment`.
 */
export async function createAccountCheckoutForSelection(input: {
  userId: string;
  workspaceId: string;
  platform: string;
  pendingAccountIds: string[];
}): Promise<string | null> {
  const adminDb = getAdminDb();
  const userEmail = (await adminDb.collection('users').doc(input.userId).get()).data()?.email as
    | string
    | undefined;
  if (!userEmail) return null;

  try {
    const { url } = await createAccountCheckoutSession({
      userId: input.userId,
      userEmail,
      pendingAccountIds: input.pendingAccountIds,
      workspaceId: input.workspaceId,
    });
    return url;
  } catch (error) {
    await reportServerError(error, 'billing.selection_checkout_create', {
      distinctId: input.userId,
    });
    return null;
  }
}
