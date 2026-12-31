import { NextRequest, NextResponse } from 'next/server';
import { reportServerError } from '@/lib/server-error-reporting';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb, getAdminAuth } from '@/lib/firebase-admin';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import Stripe from 'stripe';
import { SubscriptionService } from '@/services/subscription-service';
import { retryStripeCall } from '@/lib/stripe-retry';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { hardDeleteWorkspace } from '@/lib/workspace-hard-delete';
import { generateDeletionConfirmationCode } from '@/lib/deletion-confirmation-code';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { parseDeletionReason } from '@/lib/account-deletion-reasons';
import { isBillingOff, stripeSecretKey } from '@/lib/billing/billing-off';
import { REVIEW_BONUSES_COLLECTION } from '@/lib/billing/review-bonus';
import { eraseYouTubeDataOfUser } from '@/lib/youtube-data/sweep';

/**
 * User-initiated account deletion endpoint
 * Allows users to delete their own account and all associated data
 */
export async function POST(request: NextRequest) {
  try {
    // Verify authentication - use verifyAuthOrRespond since we're deleting the account
    // (subscription check not needed for account deletion)
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) {
      return authResult;
    }

    // Use the authenticated user's ID - users can only delete their own account
    const userId = authResult.userId;

    const db = getAdminDb();
    const confirmationCode = generateDeletionConfirmationCode(userId);

    const body = await request.json().catch(() => {
      // error-reporting: log-only — the reason is optional; a missing or
      // malformed body just means none was given.
      return {};
    });
    const { reason, reasonOther } = parseDeletionReason(body);

    // Log the deletion request
    await db.collection('dataDeletionRequests').doc(confirmationCode).set({
      userId,
      confirmationCode,
      requestedAt: Timestamp.now(),
      status: 'pending',
      source: 'user-initiated',
    });

    // YouTube data first, and nothing else until it is gone: a failure here
    // leaves the account in place to try again, with every channel already
    // marked for the sweep to finish (`youtube-data/sweep.ts`).
    await eraseYouTubeDataOfUser(userId);

    // Before the rest is deleted, while the context still exists to read.
    await captureAccountDeleted(db, userId, reason, reasonOther);

    // Delete Stripe customer and subscriptions first (before Firestore cleanup)
    await deleteStripeCustomerData(userId);

    // Delete user data from all collections
    await deleteAllUserData(userId);

    // Delete the Firebase Auth user LAST — after all data is gone. Otherwise
    // the account stays signable-in and would regenerate a profile on next
    // login. Non-fatal: the user may already be absent from Auth.
    await deleteFirebaseAuthUser(userId);

    // Update deletion status
    await db.collection('dataDeletionRequests').doc(confirmationCode).update({
      status: 'completed',
      completedAt: Timestamp.now(),
    });

    return NextResponse.json({
      success: true,
      confirmationCode,
      message: 'Account and all associated data have been deleted successfully',
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.user.delete_account', {
      body: { error: 'Failed to delete account' },
    });
  }
}

/**
 * The `user_account_deleted` event: why they left and how far they got.
 *
 * Deletion used to leave no event, so a churn could only be reconstructed from
 * autocapture clicks. Context is read with `.count()` aggregations (one read
 * each) and the Auth record's creation time. Best-effort: nothing here may stop
 * a deletion the user asked for.
 *
 * The same event takes the person out of every PostHog email (#3215). Deleting
 * the PostHog person would also erase this event, the churn record deletion
 * exists to keep, so the person stays but loses what reaches an inbox:
 * `account_disabled` is the property the project's test-account filter (and so
 * every workflow trigger and broadcast audience) already excludes, and the
 * email itself goes, so a workflow already in flight has no address to send its
 * next step to. That is why the context reads may fail without taking the
 * capture with them.
 */
async function captureAccountDeleted(
  db: FirebaseFirestore.Firestore,
  userId: string,
  reason: string | null,
  reasonOther: string | null,
): Promise<void> {
  const context = await readDeletionContext(db, userId);
  await captureServer(
    userId,
    EVENTS.USER_ACCOUNT_DELETED,
    {
      reason: reason ?? 'not_given',
      reason_other: reasonOther,
      ...context,
    },
    {
      set: { account_disabled: true, account_deleted_at: new Date().toISOString() },
      unset: ['email', 'displayName'],
    },
  );
}

async function readDeletionContext(
  db: FirebaseFirestore.Firestore,
  userId: string,
): Promise<{ account_age_days: number | null; published_posts: number | null; social_accounts: number | null }> {
  try {
    const [authUser, published, socials] = await Promise.all([
      // error-reporting: log-only — without the Auth record the age is null.
      getAdminAuth().getUser(userId).catch(() => null),
      db.collection('posts').where('ownerId', '==', userId).where('status', '==', 'published').count().get(),
      db.collection('social_accounts').where('ownerId', '==', userId).count().get(),
    ]);
    const created = authUser?.metadata.creationTime ? Date.parse(authUser.metadata.creationTime) : NaN;
    return {
      account_age_days: Number.isFinite(created) ? Math.floor((Date.now() - created) / 86_400_000) : null,
      published_posts: published.data().count,
      social_accounts: socials.data().count,
    };
  } catch (error) {
    // error-reporting: log-only — context for an event that is sent anyway.
    console.warn('[User Account Delete] account_deleted context read failed:', error);
    return { account_age_days: null, published_posts: null, social_accounts: null };
  }
}

/**
 * Generate unique confirmation code for tracking deletion requests
 */

/**
 * Delete Stripe customer and all associated subscriptions
 * This should be called before deleting Firestore data to ensure proper cleanup
 */
async function deleteStripeCustomerData(userId: string): Promise<void> {
  const secretKey = stripeSecretKey();
  if (!secretKey) {
    if (!isBillingOff()) console.warn('STRIPE_SECRET_KEY not set, skipping Stripe customer deletion');
    return;
  }

  try {
    const stripe = new Stripe(secretKey, {
      apiVersion: '2026-11-18.endive',
    });

    // Get user's subscription data to find Stripe customer ID
    const subscription = await SubscriptionService.getUserSubscription(userId);
    
    if (subscription?.stripeCustomerId) {
      const customerId = subscription.stripeCustomerId;
      
      // Cancel all active subscriptions for this customer
      try {
        // Wrap Stripe API call with retry logic
        const subscriptions = await retryStripeCall(async () =>
          stripe.subscriptions.list({
            customer: customerId,
            status: 'all',
            limit: 100,
          })
        );

        // Cancel all active/trialing subscriptions
        for (const sub of subscriptions.data) {
          if (['active', 'trialing', 'past_due'].includes(sub.status)) {
            try {
              console.log(`[User Account Delete] Canceling subscription: ${sub.id}`);
              await retryStripeCall(async () => stripe.subscriptions.cancel(sub.id));
              console.log(`[User Account Delete] Successfully canceled subscription: ${sub.id}`);
            } catch (cancelError) {
              // Reported. The previous comment here described cancelling a
              // Cloud Task; this cancels a STRIPE SUBSCRIPTION while deleting
              // the account. Swallowing it means the user deletes their account
              // and keeps being charged, with the only trace a warning nobody
              // reads. Still not rethrown — the remaining subscriptions and the
              // Firestore teardown must run either way.
              await reportServerError(cancelError, 'stripe.cancel_on_account_delete', {
                distinctId: userId,
                subscriptionId: sub.id,
              });
            }
          }
        }
      } catch (listError) {
        // error-reporting: log-only — best-effort teardown; the remaining cleanup
        // still runs
        console.warn(`[User Account Delete] Error listing subscriptions for customer ${customerId}:`, listError);
        // Continue with customer deletion even if we can't list subscriptions
      }

      // Delete the Stripe customer
      try {
        console.log(`[User Account Delete] Deleting Stripe customer: ${customerId}`);
        await retryStripeCall(async () => stripe.customers.del(customerId));
        console.log(`[User Account Delete] Successfully deleted Stripe customer: ${customerId}`);
      } catch (deleteError) {
        // error-reporting: log-only — best-effort teardown; the remaining cleanup
        // still runs
        console.warn(`[User Account Delete] Error deleting Stripe customer ${customerId}:`, deleteError);
        // Continue with Firestore cleanup even if Stripe deletion fails
      }
    } else {
      console.log(`[User Account Delete] No Stripe customer ID found for user ${userId}, skipping Stripe cleanup`);
    }
  } catch (error) {
    // error-reporting: log-only — best-effort teardown; the remaining cleanup
    // still runs
    console.error(`[User Account Delete] Error deleting Stripe customer data for user ${userId}:`, error);
    // Don't throw - continue with Firestore cleanup even if Stripe cleanup fails
    // The customer.deleted webhook will handle cleanup if customer is deleted later
  }
}

/**
 * Delete the Firebase Auth user record.
 *
 * Without this, account deletion leaves the login intact — the user could sign
 * back in and regenerate a profile. Non-fatal: if the Auth user is already gone
 * (e.g. deleted out-of-band), we log and continue.
 */
async function deleteFirebaseAuthUser(userId: string): Promise<void> {
  try {
    await getAdminAuth().deleteUser(userId);
    console.log(`[User Account Delete] Deleted Firebase Auth user: ${userId}`);
  } catch (error) {
    // error-reporting: log-only — the Auth user may already be gone; Firestore
    // cleanup still runs
    console.warn(`[User Account Delete] Error deleting Firebase Auth user ${userId}:`, error);
  }
}

/**
 * Delete all user data from all collections
 */
async function deleteAllUserData(userId: string): Promise<void> {
  const db = getAdminDb();

  try {
    // Delete user account data
    await deleteUserAccountData(userId, db);

    // Delete user posts. NOTE: posts key on `ownerId`, not `userId` — the old
    // 'userId' query matched nothing and left posts behind. Workspace hard-delete
    // also sweeps posts by workspaceId; this is the direct safety net.
    await deleteCollection(db, 'posts', 'ownerId', userId);

    // Delete user workspaces
    await deleteUserWorkspaces(userId, db);

    // Delete legacy campaigns (deprecated but may exist in old accounts)
    await deleteCollection(db, 'campaigns', 'userId', userId);

    // Delete user feedback
    await deleteCollection(db, 'feedback', 'userId', userId);

    // Delete user subscriptions
    await deleteCollection(db, 'subscriptions', 'userId', userId);

    // Delete social accounts
    await deleteCollection(db, 'social_accounts', 'ownerId', userId);

    // A connect that never finished: it holds the tokens and accounts its
    // picker offered.
    await deleteCollection(db, 'oauth_sessions', 'userId', userId);

    // Delete MCP OAuth grants (agent-service `oauth_refresh_tokens`, keyed by
    // `user_id`) so the user's AI connection is revoked on account deletion.
    await deleteCollection(db, 'oauth_refresh_tokens', 'user_id', userId);

    console.log(`Successfully deleted all data for user: ${userId}`);
  } catch (error) {
    console.error(`Error deleting data for user ${userId}:`, error);
    throw error;
  }
}

/**
 * Delete user account document and related settings
 */
async function deleteUserAccountData(userId: string, db: FirebaseFirestore.Firestore): Promise<void> {
  const batch = db.batch();
  
  // Delete user document
  const userRef = db.collection('users').doc(userId);
  batch.delete(userRef);

  // Delete user settings
  const settingsRef = db.collection('userSettings').doc(userId);
  batch.delete(settingsRef);

  // Delete user preferences
  const preferencesRef = db.collection('userPreferences').doc(userId);
  batch.delete(preferencesRef);

  // The review bonus record (`billing/review-bonus.ts`): it holds the email and the review link.
  batch.delete(db.collection(REVIEW_BONUSES_COLLECTION).doc(userId));

  await batch.commit();
}

/**
 * Delete user workspaces with full cascade cleanup
 * Uses hardDeleteWorkspace for complete data removal across all collections
 */
async function deleteUserWorkspaces(userId: string, db: FirebaseFirestore.Firestore): Promise<void> {
  const workspacesQuery = await db.collection('workspaces')
    .where('ownerId', '==', userId)
    .get();

  for (const workspaceDoc of workspacesQuery.docs) {
    const workspaceId = workspaceDoc.id;
    try {
      console.log(`[User Account Delete] Hard-deleting workspace: ${workspaceId}`);
      await hardDeleteWorkspace(workspaceId);
      console.log(`[User Account Delete] Successfully hard-deleted workspace: ${workspaceId}`);
    } catch (error) {
      // error-reporting: log-only — best-effort teardown; the remaining cleanup
      // still runs
      console.warn(`[User Account Delete] Error hard-deleting workspace ${workspaceId}:`, error);
      // Continue with other workspaces even if one fails
    }
  }

  // And out of every workspace they were invited into. Those are someone
  // else's and stay; only this person's membership goes.
  const joined = await db.collection('workspaces').where('members', 'array-contains', userId).get();
  for (const workspaceDoc of joined.docs) {
    if (workspaceDoc.get('ownerId') === userId) continue;
    try {
      await workspaceDoc.ref.update({
        members: FieldValue.arrayRemove(userId),
        [`memberJoinedAt.${userId}`]: FieldValue.delete(),
        [`memberRoles.${userId}`]: FieldValue.delete(),
      });
    } catch (error) {
      // error-reporting: log-only — best-effort teardown; the remaining cleanup
      // still runs
      console.warn(`[User Account Delete] Error leaving workspace ${workspaceDoc.id}:`, error);
    }
  }
}

/**
 * Helper function to delete documents from a collection by field value
 */
async function deleteCollection(
  db: FirebaseFirestore.Firestore,
  collectionName: string,
  fieldName: string,
  fieldValue: string
): Promise<void> {
  const query = await db.collection(collectionName)
    .where(fieldName, '==', fieldValue)
    .get();

  if (query.empty) {
    return;
  }

  const batch = db.batch();
  query.docs.forEach(doc => {
    batch.delete(doc.ref);
  });

  await batch.commit();
}


