import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { abandonedAccountFields, releasedAccountFields } from '@/lib/socials/account-billing';
import {
  syncAccountQuantity,
  type QuantitySyncResult,
} from '@/lib/billing/account-subscription';
import { captureSocialAccountDisconnected } from '@/lib/social-connect-analytics';
import { reportServerError } from '@/lib/server-error-reporting';
import { enforcePlanAccountLimit } from '@/lib/billing/pro-subscription';
import { workspaceAccess } from '@/lib/workspace-access';
import { can } from '@/lib/workspace-roles';
import { emitAccountEvent } from '@/lib/webhooks/emit';
import { draftScheduledPostsForAccount } from '@/lib/socials/draft-stranded-posts';
import { youtubeDeletionStamp } from '@/lib/youtube-data/stamp';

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
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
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

    // Ownership is checked on the account document, not on a workspaceId from
    // the query string. The caller does not get to nominate which workspace it
    // belongs to. The one who pays for the account (`ownerId`, the workspace
    // owner) may always give it back; on Agency so may an admin of the
    // account's workspace, as long as that workspace's owner is who pays.
    const billingOwnerId = typeof account?.ownerId === 'string' ? account.ownerId : '';
    if (!billingOwnerId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    if (billingOwnerId !== userId) {
      const access =
        typeof account?.workspaceId === 'string' ? await workspaceAccess(userId, account.workspaceId) : null;
      if (!access || access.ownerId !== billingOwnerId || !can(access.role, 'disconnect_account', access.rolesOn)) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
      }
    }

    const alreadyReleased =
      account?.billingState === 'released' || account?.billingState === 'abandoned';

    // A parked account is given back as ABANDONED, not released.
    //
    // Same user gesture, different fact: `pending_payment` means the checkout
    // never completed, which is exactly what `checkout.session.expired` and the
    // nightly sweep already record. Reaching that state by clicking is not a
    // different event, so it must not produce a different one.
    //
    // Both branches discard the stored OAuth tokens; they differ only in the
    // billing state they record.
    const wasPending = account?.billingState === 'pending_payment';

    // A YouTube channel's data is deleted a few days later, unless it is
    // reconnected (`youtube-data/stamp.ts`). In this write, so a disconnect
    // cannot succeed without it.
    await accountRef.update({
      ...(wasPending ? abandonedAccountFields() : releasedAccountFields()),
      ...youtubeDeletionStamp(account, 'disconnected'),
    });
    if (!alreadyReleased) await emitAccountEvent('account.disconnected', accountId, account?.workspaceId);

    // Its scheduled posts can no longer publish; as drafts they wait for a
    // reconnect instead of failing one by one at their slots. Runs on a repeat
    // too, so a post left behind by an earlier failed pass is picked up.
    let movedToDraft = 0;
    try {
      movedToDraft = await draftScheduledPostsForAccount(accountId, billingOwnerId);
    } catch (error) {
      await reportServerError(error, 'socials.disconnect.find_scheduled', { distinctId: billingOwnerId });
    }

    // Host-memory caches key on this; a disconnected account must stop being
    // offered as a publish target.
    if (account?.workspaceId) {
      await adminDb.collection('workspaces').doc(account.workspaceId).update({
        connectionsModifiedAt: Timestamp.now(),
      });
    }

    // Best-effort: the slot is already released in Firestore, which is the
    // source of truth. A Stripe hiccup must not fail the disconnect or leave
    // the user unable to give an account back — `cron/billing-reconcile` repairs
    // any drift, and until per-account billing is provisioned this is a no-op.
    let quantitySynced = false;
    let sync: QuantitySyncResult | undefined;
    try {
      sync = await syncAccountQuantity(billingOwnerId);
      quantitySynced = sync.changed;
    } catch (error) {
      await reportServerError(error, 'billing.sync_on_disconnect', { distinctId: billingOwnerId });
    }

    // Free/Pro plans: the freed slot brings back the oldest paused account, and
    // on Pro the extra-account item drops. A no-op for any other model.
    try {
      await enforcePlanAccountLimit(billingOwnerId);
    } catch (error) {
      await reportServerError(error, 'billing.plans_on_disconnect', { distinctId: billingOwnerId });
    }

    // Churn, and the partner of `social_account_connected`. Disconnecting
    // INSIDE the free allowance moves no Stripe quantity, so it leaves no trace
    // there at all — and that is exactly the population whose churn matters
    // most, because they were the ones about to become payers.
    //
    // `alreadyReleased` keeps an idempotent repeat out of the number: the same
    // disconnect clicked twice is one piece of churn.
    await captureSocialAccountDisconnected({
      userId,
      platform: (account?.platform as string | undefined) ?? null,
      workspaceId: (account?.workspaceId as string | undefined) ?? null,
      releasedASeat: sync?.changed ?? false,
      quantityFrom: sync?.changed ? sync.from : null,
      quantityTo: sync?.changed ? sync.to : null,
      billableAccounts: sync?.billable ?? null,
      alreadyReleased,
      movedToDraft,
    });

    return NextResponse.json({
      success: true,
      accountId,
      quantitySynced,
      platform: account?.platform ?? null,
      alreadyReleased,
      movedToDraft,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.disconnect', {
      accountId: params.accountId,
    });
  }
}
