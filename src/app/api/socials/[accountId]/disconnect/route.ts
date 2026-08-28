import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { releasedAccountFields } from '@/lib/socials/account-billing';
import { syncAccountQuantity } from '@/lib/billing/account-subscription';
import { reportServerError } from '@/lib/server-error-reporting';

const adminDb = getAdminDb();

/**
 * Give a connected social account back.
 *
 * This exists because disconnecting is now a billing event, and billing state
 * must not be client-writable. Until this route, the web UI wrote
 * `{ isActive: false }` straight to Firestore from the browser
 * (`socials-tab.tsx`), which `firestore.rules` permits — the owner may write
 * their own `social_accounts` docs. That rule is what a later PR closes, and it
 * cannot close until every writer is server-side.
 *
 * `verifyAuthOrRespond`, not `verifyAuthAndSubscription`: a user whose
 * subscription has lapsed must still be able to disconnect. Gating the release
 * of a paid slot behind an active subscription is precisely backwards.
 *
 * Soft delete, deliberately. Posts reference `accountId`, and a hard delete
 * orphans their history. Nothing on the user's social platform is touched: the
 * account is disconnected from Antwork, not deleted from LinkedIn.
 *
 * Idempotent — disconnecting an already-released account answers 200.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ accountId: string }> }) {
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;
    const accountId = params.accountId;

    const accountRef = adminDb.collection('social_accounts').doc(accountId);
    const accountDoc = await accountRef.get();

    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const account = accountDoc.data();

    // Ownership is checked on `ownerId` alone, not on a workspaceId from the
    // query string. The caller does not get to nominate which workspace it
    // belongs to.
    if (account?.ownerId !== userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const alreadyReleased = account?.billingState === 'released';

    await accountRef.update(releasedAccountFields());

    // Host-memory caches key on this; a disconnected account must stop being
    // offered as a publish target.
    if (account?.workspaceId) {
      await adminDb.collection('workspaces').doc(account.workspaceId).update({
        connectionsModifiedAt: admin.firestore.Timestamp.now(),
      });
    }

    // Best-effort: the slot is already released in Firestore, which is the
    // source of truth. A Stripe hiccup must not fail the disconnect or leave
    // the user unable to give an account back — `cron/billing-reconcile` repairs
    // any drift, and until per-account billing is provisioned this is a no-op.
    let quantitySynced = false;
    try {
      const result = await syncAccountQuantity(userId);
      quantitySynced = result.changed;
    } catch (error) {
      await reportServerError(error, 'billing.sync_on_disconnect', { distinctId: userId });
    }

    return NextResponse.json({
      success: true,
      accountId,
      quantitySynced,
      platform: account?.platform ?? null,
      alreadyReleased,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.disconnect', {
      accountId: params.accountId,
    });
  }
}
