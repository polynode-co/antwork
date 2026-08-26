import { getAdminDb, admin } from '@/lib/firebase-admin';
import { createAccountCheckoutSession } from '@/lib/billing/account-subscription';
import { captureSocialConnectFailed } from '@/lib/social-connect-analytics';

/**
 * Park an account the user has connected but not yet paid for, and hand back
 * the checkout URL to send them to.
 *
 * The document is written NOW, in `pending_payment`, rather than parked in
 * `oauth_sessions`. Those expire in ten minutes, and a user who leaves to find
 * a card will lose the connection entirely; the Checkout session's own 24h life
 * is the TTL instead. `accountUsable` excludes `pending_payment`, so nothing can
 * publish from it while it waits.
 *
 * Returns null when billing is not provisioned in this environment, so the
 * caller can fall back to refusing rather than creating an account that will
 * never be paid for.
 */
export async function provisionPendingAccount(input: {
  userId: string;
  userEmail: string;
  workspaceId: string;
  platform: string;
  accountData: Record<string, unknown>;
}): Promise<{ checkoutUrl: string; accountId: string } | null> {
  const adminDb = getAdminDb();

  const ref = await adminDb.collection('social_accounts').add({
    ...input.accountData,
    ownerId: input.userId,
    workspaceId: input.workspaceId,
    platform: input.platform,
    // Not usable, not billable, tokens preserved.
    isActive: false,
    billingState: 'pending_payment',
    connectedAt: admin.firestore.Timestamp.now(),
    firstConnectedAt: admin.firestore.Timestamp.now(),
  });

  try {
    const { url, sessionId } = await createAccountCheckoutSession({
      userId: input.userId,
      userEmail: input.userEmail,
      pendingAccountIds: [ref.id],
      workspaceId: input.workspaceId,
    });
    await ref.update({ pendingCheckoutSessionId: sessionId });
    return { checkoutUrl: url, accountId: ref.id };
  } catch (error) {
    // The checkout could not be created, so the account must not linger in a
    // state nobody will ever resolve. Drop it and let the caller refuse.
    await ref.delete();
    await captureSocialConnectFailed({
      userId: input.userId,
      workspaceId: input.workspaceId,
      platform: input.platform,
      reason: 'account_checkout_unavailable',
    });
    throw error;
  }
}
