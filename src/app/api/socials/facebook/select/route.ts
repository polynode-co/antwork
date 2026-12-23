import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { checkSocialAccountLimit } from '@/lib/quota-helpers';
import { reportServerError } from '@/lib/server-error-reporting';
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome';
import { pickerActorOrRespond } from '@/lib/client-links/picker-auth';
import { isClientActor } from '@/lib/client-links/actor';
import { captureSocialConnected } from '@/lib/social-connect-analytics';
import { FACEBOOK_UNIFIED_LOGIN_TYPE } from '@/lib/socials/facebook-login-variant';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { deleteUnusedPickerPictures } from '@/lib/socials/picker-pictures';
import {
  isBillableAccount,
  newAccountBillingFields,
  parkedAccountBillingFields,
  reconnectedAccountBillingFields,
} from '@/lib/socials/account-billing';
import { includedSlotsLeft, resolveSelectionBilling } from '@/lib/socials/provision-over-allowance';

const adminDb = getAdminDb();

interface FacebookSessionData {
  platform: string;
  userId: string;
  // The member who started the connect; `userId` is the workspace owner, who
  // pays. Absent on a session minted before teams, where they are the same.
  actorId?: string;
  workspaceId: string;
  accessToken: string;
  expiresAt?: Timestamp;
  expiresIn?: number;
  accounts: Array<{
    id: string;
    name: string;
    handle?: string;
    type: 'page';
    accessToken: string;
    profileImageUrl?: string | null;
  }>;
  appScopedUserId?: string | null; // App-scoped user ID for data deletion matching
  /** Which login minted the tokens; set by the callback's partial-batch handoff. */
  loginType?: string;
  onboarding?: boolean;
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

    const sessionData = sessionDoc.data() as FacebookSessionData | undefined;

    if (!sessionData) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Verify platform matches
    if (sessionData.platform !== 'facebook') {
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

    const { userId, workspaceId, accessToken, expiresAt, accounts, onboarding } = sessionData;

    if (!userId || !workspaceId || !accessToken || !accounts) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Track which account IDs were part of THIS OAuth session
    // We only want to deactivate accounts that were in this session but not selected
    // This prevents deactivating previously connected accounts that weren't part of this OAuth flow
    const sessionAccountIds = new Set(accounts.map((acc: { id: string }) => String(acc.id)));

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

    // Check social account limit before creating new accounts
    // Also track which accounts were already connected before this OAuth session
    // This prevents deactivating accounts that were already connected
    // Which accounts are already PAID FOR, by the same predicate
    // `countBillableAccounts` applies. Not `isActive`: the two disagreed, and a
    // paid account whose token had died read as an addition, so a reauth
    // through the picker opened a checkout for something already billed.
    const existingFacebookAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .get();

    const paidAccountIds = new Set(
      existingFacebookAccounts.docs
        .filter(doc => isBillableAccount(doc.data()))
        .map(doc => String(doc.data().accountId))
    );

    try {

      const newAccounts = selectedAccounts.filter((acc: { id: string }) => 
        !paidAccountIds.has(acc.id)
      );

      // Check limit for each new account (the function checks total count)
      // We need to verify we have enough slots for all new accounts
      if (newAccounts.length > 0) {
        await checkSocialAccountLimit(userId, newAccounts.length, 'facebook', authenticatedUserId);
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
        await reportServerError(error, 'socials.facebook_select.account_limit_check', {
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

    // Get app-scoped user ID from session (stored during OAuth callback)
    const appScopedUserId = sessionData?.appScopedUserId || null;

    // Additions the allowance still covers go live now; only the rest are
    // parked. Read once, before the loop, because the loop's own writes would
    // move it.
    let freeSlots = pendingPayment ? await includedSlotsLeft(userId) : 0;

    // Sync selected accounts
    for (const account of selectedAccounts) {
      const accountId = String(account.id); // Ensure ID is always stored as string
      const accountType = account.type;

      // Check if account already exists
      const existingAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountId', '==', accountId)
        .limit(1)
        .get();

      const accountData: Record<string, unknown> = {
        workspaceId,
        accountName: account.name,
        accountHandle: account.handle || account.name,
        accountType,
        profileImageUrl: account.profileImageUrl || null,
        isActive: true,
        lastSyncAt: Timestamp.now(),
        accessToken: account.accessToken,
        expiresAt,
        tokenHealthStatus: 'healthy',
        // Store the main user access token (long-lived) for future API calls and token refresh
        mainAccessToken: accessToken,
        // Store app-scoped user ID for data deletion matching
        // Meta sends this ID in deletion requests, not the Page ID
        appScopedUserId: appScopedUserId,
        // So a reconnect takes the same login (`facebook-login-variant.ts`).
        ...(sessionData.loginType ? { loginType: sessionData.loginType } : {}),
      };

      // Is this page an addition, or a reconnect of one already live? Exactly
      // the question the limit check above asked, asked the same way — anything
      // else lets the two disagree, and the disagreement is what shipped a free
      // account: the check counted a dormant document as new and charged for
      // it, the write treated the same document as a reconnect and activated
      // it.
      let parking = pendingPayment && !paidAccountIds.has(accountId);
      if (parking && freeSlots > 0) {
        freeSlots -= 1;
        parking = false;
      }

      if (!existingAccounts.empty) {
        // Update existing account
        await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
          ...accountData,
          connectedAt: Timestamp.now(),
          ...(parking ? parkedAccountBillingFields() : reconnectedAccountBillingFields()),
        });
        if (parking) pendingAccountIds.push(existingAccounts.docs[0].id);
      } else {
        // Create new account
        const newAccountRef = await adminDb.collection('social_accounts').add({
          workspaceId,
          ownerId: userId,
          connectedBy: authenticatedUserId,
          platform: 'facebook',
          accountId,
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

    // Deactivate pages that were part of THIS OAuth session but are no longer selected
    // IMPORTANT: Only deactivate accounts that were in the current session, not all existing accounts
    // This prevents deactivating previously connected accounts that weren't part of this OAuth flow
    const allFacebookQuery = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountType', '==', 'page')
      .get();

    for (const accountDoc of allFacebookQuery.docs) {
      const accountData = accountDoc.data();
      const accountId = String(accountData.accountId);
      
      // Only deactivate if:
      // 1. The account was part of THIS OAuth session (in sessionAccountIds)
      // 2. AND it's not in the selected accounts list
      // 3. AND it is NOT one the user is already paying for (not in paidAccountIds)
      // This prevents deactivating accounts that were already connected before this session
      if (sessionAccountIds.has(accountId) && 
          !selectedAccountIds.includes(accountId) &&
          !paidAccountIds.has(accountId)) {
        // Page was in this session but no longer selected - mark as inactive
        // Only deactivate if it wasn't already connected before this session
        await accountDoc.ref.update({
          isActive: false,
          lastSyncAt: Timestamp.now(),
        });
      }
    }

    // Update workspace settings to mark Facebook as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.facebook': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    // The picker stored a picture for every Page it offered.
    try {
      await deleteUnusedPickerPictures(
        workspaceId,
        'facebook',
        [...sessionAccountIds].filter((id) => !selectedAccountIds.includes(id)),
      );
    } catch (error) {
      // error-reporting: log-only — tidying after a connect that already succeeded.
      console.warn('[facebook select] could not delete unused pictures:', error);
    }

    await captureSocialConnected({
      // A client has no person of their own: the owner's, like the callbacks.
      userId: isClientActor(authenticatedUserId) ? userId : authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'facebook',
      // The picker is only reachable from a fresh connect, never from
      // the reconnect button, which auto-connects in the callback.
      isReconnect: false,
      via: 'account_select',
      accountCount: selectedAccounts.length,
      // The split's arm, as the callback's own connects carry it.
      loginType: sessionData.loginType === FACEBOOK_UNIFIED_LOGIN_TYPE ? 'unified' : 'facebook',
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

        platform: 'facebook',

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
        const params = new URLSearchParams({ paywall: pendingAccountIds[0], platform: 'facebook' });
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
    return serverErrorResponse(error, 'api.socials.facebook.select', {
      body: { error: 'Failed to connect accounts' },
    });
  }
}

