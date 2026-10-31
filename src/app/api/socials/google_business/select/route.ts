import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { checkSocialAccountLimit } from '@/lib/quota-helpers';
import { reportServerError } from '@/lib/server-error-reporting';
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome';
import { pickerActorOrRespond } from '@/lib/client-links/picker-auth';
import { canUsePlatformById } from '@/lib/platforms/gated-server';
import { isClientActor } from '@/lib/client-links/actor';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { captureSocialConnected } from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import {
  isBillableAccount,
  newAccountBillingFields,
  parkedAccountBillingFields,
  reconnectedAccountBillingFields,
} from '@/lib/socials/account-billing';
import { includedSlotsLeft, resolveSelectionBilling } from '@/lib/socials/provision-over-allowance';
import type { PickerLocation } from '@/lib/platforms/google-business/api';

/**
 * Connect the locations picked after a Google Business Profile consent, one
 * social account each, all holding the same Google tokens. YouTube's channel
 * select, location for channel, including the over-allowance billing: picks
 * past the included slots are parked `pending_payment` and answered 402 with a
 * checkout or a `paywallUrl`.
 */

const adminDb = getAdminDb();

interface GoogleBusinessSessionData {
  platform: string;
  userId: string;
  // The member who started the connect; `userId` is the workspace owner, who
  // pays. Absent on a session minted before teams, where they are the same.
  actorId?: string;
  workspaceId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: Timestamp;
  expiresIn?: number;
  // Locations, as `listPickerLocations` offered them.
  accounts: PickerLocation[];
  onboarding?: boolean;
  reauthAccountId?: string;
  expiresAtTimestamp?: Timestamp;
}

export async function POST(request: NextRequest) {
  try {
    // No subscription check (not verifyAuthAndSubscription)
    // because users connect social accounts during onboarding BEFORE they have a subscription
    // A signed-in member, or a client answering from their client link.
    const authResult = await pickerActorOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult;
    // Gated (`platforms/gated.ts`): only an allowlisted tester answers this picker.
    if (!(await canUsePlatformById('google_business', authenticatedUserId))) {
      return NextResponse.json({ error: 'Not available', code: 'platform_unavailable' }, { status: 403 });
    }

    const body = await request.json();
    const { sessionId, selectedAccountIds } = body;

    if (!sessionId || !selectedAccountIds || !Array.isArray(selectedAccountIds)) {
      return NextResponse.json(
        { error: 'Missing sessionId or selectedAccountIds' },
        { status: 400 }
      );
    }

    // Fetch session data
    const sessionDoc = await adminDb.collection('oauth_sessions').doc(sessionId).get();

    if (!sessionDoc.exists) {
      return NextResponse.json(
        { error: 'Session not found or expired' },
        { status: 404 }
      );
    }

    const sessionData = sessionDoc.data() as GoogleBusinessSessionData | undefined;

    if (!sessionData) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Verify platform matches
    if (sessionData.platform !== 'google_business') {
      return NextResponse.json(
        { error: 'Invalid session platform' },
        { status: 400 }
      );
    }

    // Verify the authenticated user owns this session
    if ((sessionData.actorId ?? sessionData.userId) !== authenticatedUserId) {
      return NextResponse.json(
        { error: 'Unauthorized - session does not belong to authenticated user', code: 'session_owner_mismatch' },
        { status: 403 }
      );
    }
    
    // Check if session has expired
    if (sessionData.expiresAtTimestamp) {
      const expiresAt = sessionData.expiresAtTimestamp.toDate();
      if (expiresAt < new Date()) {
        await adminDb.collection('oauth_sessions').doc(sessionId).delete();
        return NextResponse.json(
          { error: 'Session expired. Please try connecting again.' },
          { status: 410 }
        );
      }
    }

    const { userId, workspaceId, accessToken, refreshToken, expiresAt, accounts, onboarding } = sessionData;

    if (!userId || !workspaceId || !accessToken || !accounts) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Filter accounts to only selected ones
    const selectedAccounts = accounts.filter((acc: { id: string }) => 
      selectedAccountIds.includes(acc.id)
    );

    if (selectedAccounts.length === 0) {
      return NextResponse.json(
        { error: 'No accounts selected' },
        { status: 400 }
      );
    }

    // Set when the selection crosses the included allowance. The accounts are
    // still written — as `pending_payment` — and a checkout is returned below.
    let pendingPayment = false;
    const pendingAccountIds: string[] = [];
    // Only the ids this request CREATED. The failure path deletes these; it must
    // not delete a document that existed before the request, which posts and
    // schedules already reference.
    const createdAccountIds: string[] = [];

    // Which accounts are already PAID FOR, by the same predicate
    // `countBillableAccounts` applies. Not `isActive`: the two disagreed, and a
    // paid account whose token had died read as an addition, so a reauth
    // through the picker opened a checkout for something already billed.
    //
    // Hoisted out of the limit check because the write loop needs the same
    // answer: a location NOT in this set is an addition, and an addition past
    // the allowance must be parked whether it lands on a new document or an
    // old one.
    const existingLocationAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'google_business')
      .get();

    const paidAccountIds = new Set(
      existingLocationAccounts.docs
        .filter(doc => isBillableAccount(doc.data()))
        .map(doc => doc.data().accountId)
    );

    // Check social account limit before creating new accounts
    try {
      // Check if we're adding new accounts (not just reconnecting)
      const newAccounts = selectedAccounts.filter((acc: { id: string }) => 
        !paidAccountIds.has(acc.id)
      );

      // Check limit for each new account (the function checks total count)
      // We need to verify we have enough slots for all new accounts
      if (newAccounts.length > 0) {
        await checkSocialAccountLimit(userId, newAccounts.length, 'google_business', authenticatedUserId);
      }
    } catch (error) {
      // Per-account billing: the selection is a purchase. The URL goes back as
      // JSON rather than a redirect, because this route answers a fetch — the
      // select page navigates.
      const outcome = classifyAccountLimitError(error);

      // The refusal: a product outcome, answered 403 with a stable code the UI
      // translates. Not an `$exception`.
      if (outcome.kind === 'refused') {
        return NextResponse.json(
          { error: outcome.message, code: 'social_account_limit_reached' },
          { status: 403 }
        );
      }

      // The check itself failed, which is not the user being over the line.
      // Still refuse — failing closed is right when we cannot prove there is
      // room — but report it, because this branch used to swallow real bugs
      // under a `limit_check_failed` 403 that looked like a plan refusal.
      if (outcome.kind === 'unknown') {
        await reportServerError(error, 'socials.google_business_select.account_limit_check', {
          distinctId: userId,
        });
        return NextResponse.json(
          {
            error: 'Could not verify your account limit. Please try again.',
            code: 'limit_check_failed',
          },
          { status: 403 }
        );
      }

      // Per-account billing: the selection is a purchase, not a refusal. The
      // accounts are written below as `pending_payment` so paying does not
      // throw away the selection — the user picked these deliberately and
      // should not have to pick them again after a card form. They are inert
      // until activation: `accountUsable` excludes `pending_payment`.
      //
      // LAST, and the only branch that does not return. Every branch above it
      // exits, so this can no longer be reached by falling off the end of
      // another one — which is exactly how it broke.
      pendingPayment = true;
    }

    // Re-auth target: when reconnecting a specific location, update that exact
    // doc even if Google returns a different location id (so posts don't orphan).
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: sessionData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'google_business',
    });
    let reauthConsumed = false;

    // Additions the allowance still covers go live now; only the rest are
    // parked. Read once, before the loop, because the loop's own writes would
    // move it.
    let freeSlots = pendingPayment ? await includedSlotsLeft(userId) : 0;

    // Sync selected accounts
    for (const account of selectedAccounts) {
      const accountId = account.id;

      // Check if account already exists
      const existingAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'google_business')
        .where('accountId', '==', accountId)
        .limit(1)
        .get();

      // The refresh token's year, not the access token's hour (see google-business/token.ts).
      const accountExpiresAt = refreshToken
        ? Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000))
        : (expiresAt || Timestamp.fromDate(new Date(Date.now() + 3600 * 1000)));

      const accountData: Record<string, unknown> = {
        workspaceId,
        accountId, // re-normalize stored id to current value (matters on reauth)
        accountName: account.name,
        // A location has no handle; its address is its own field, shown without "@".
        accountHandle: '',
        googleBusinessAddress: account.handle || null,
        accountType: 'page',
        profileImageUrl: account.profileImageUrl || null,
        // The v4 posts path needs the account the location sits under.
        googleBusinessAccountName: account.googleBusinessAccountName,
        googleBusinessLanguageCode: account.languageCode || null,
        isActive: true,
        lastSyncAt: Timestamp.now(),
        accessToken,
        refreshToken: refreshToken || null,
        expiresAt: accountExpiresAt,
        tokenHealthStatus: 'healthy',
      };

      // Pick the doc to update: exact id match, else the reauth target (once).
      let updateDocId: string | null = null;
      if (!existingAccounts.empty) {
        updateDocId = existingAccounts.docs[0].id;
      } else if (reauthTarget && !reauthConsumed) {
        updateDocId = reauthTarget.id;
        reauthConsumed = true;
      }

      // Is this location an addition, or a reconnect of one already live?
      // Exactly the question the limit check above asked, asked the same way —
      // anything else lets the two disagree, and the disagreement is what
      // shipped a free account: the check counted a dormant document as new and
      // charged for it, the write treated the same document as a reconnect and
      // activated it.
      let parking = pendingPayment && !paidAccountIds.has(accountId);
      if (parking && freeSlots > 0) {
        freeSlots -= 1;
        parking = false;
      }

      if (updateDocId) {
        // Update existing account
        await adminDb.collection('social_accounts').doc(updateDocId).update({
          ...accountData,
          connectedAt: Timestamp.now(),
          ...(parking ? parkedAccountBillingFields() : reconnectedAccountBillingFields()),
        });
        if (parking) pendingAccountIds.push(updateDocId);
      } else {
        // Create new account
        const newAccountRef = await adminDb.collection('social_accounts').add({
          ownerId: userId,
          connectedBy: authenticatedUserId,
          platform: 'google_business',
          ...accountData,
          connectedAt: Timestamp.now(),
          ...newAccountBillingFields(),
          ...(parking ? parkedAccountBillingFields() : {}),
        });
        if (parking) {
          pendingAccountIds.push(newAccountRef.id);
          createdAccountIds.push(newAccountRef.id);
        }
      }
    }

    // Unlike youtube/select, nothing is deactivated here. The picker shows the
    // locations already connected ticked and disabled, and never sends them
    // back in `selectedAccountIds`, so "offered and not selected" would switch
    // off every location connected before: a business adding its second
    // branch would lose its first. Disconnecting is a deliberate action on
    // Connections, never a side effect of adding a location.

    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.google_business': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    await captureSocialConnected({
      // A client has no person of their own: the owner's, like the callbacks.
      userId: isClientActor(authenticatedUserId) ? userId : authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'google_business',
      // The picker is only reachable from a fresh connect, never from
      // the reconnect button, which auto-connects in the callback.
      isReconnect: false,
      via: 'account_select',
      accountCount: selectedAccounts.length,
    });
    await nameWorkspaceAfterAccount(sessionData.workspaceId);

    // The selection crossed the allowance. The accounts are written and inert;

    // hand back a checkout that activates them, so paying does not cost the

    // user their picks. A failure to create the session releases them rather

    // than leaving accounts nobody will ever resolve.

    if (pendingPayment && pendingAccountIds.length > 0) {

      const billing = await resolveSelectionBilling({

        userId,

        workspaceId,

        platform: 'google_business',

        pendingAccountIds,

        trigger: 'account_select',

        deferCheckout: true,

      });

      if (billing.outcome === 'failed') {

        // Only what this request created. A parked document that already
        // existed is left `pending_payment` rather than deleted: posts,
        // schedules and metrics reference it by id, and the nightly
        // `cron/billing-reconcile` drains it to `abandoned` if the user never
        // comes back.

        await Promise.all(

          createdAccountIds.map((id) =>

            adminDb.collection('social_accounts').doc(id).delete()

          )

        );

        return NextResponse.json(

          { error: 'Could not start checkout. Please try again.', code: 'account_billing_unavailable' },

          { status: 503 }

        );

      }

      // No card on file: the picker sends the user to the connections page,
      // where `PaywallDialog` offers pay, swap or later for what was parked.
      if (billing.outcome === 'paywall') {
        const params = new URLSearchParams({ paywall: pendingAccountIds[0], platform: 'google_business' });
        return NextResponse.json(
          {
            code: 'account_payment_required',
            paywallUrl: `/workspace/${workspaceId}/connections?${params.toString()}`,
            pending: pendingAccountIds.length,
          },
          { status: 402 }
        );
      }
      if (billing.outcome === 'checkout') {
        return NextResponse.json(
          {
            code: 'account_payment_required',
            checkoutUrl: billing.url,
            pending: pendingAccountIds.length,
          },
          { status: 402 }
        );
      }
      // Otherwise the user already had a card on file: the accounts are live
      // and the quantity has moved. Falls through to the ordinary success
      // response below, with no checkout in the way.

    }


    return NextResponse.json({
      success: true,
      connectedAccounts: selectedAccounts.length,
      onboarding: onboarding || false,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.google_business.select', {
      body: { error: 'Failed to connect accounts' },
    });
  }
}

