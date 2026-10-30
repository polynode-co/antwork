import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { checkSocialAccountLimit } from '@/lib/quota-helpers';
import { reportServerError } from '@/lib/server-error-reporting';
import { classifyAccountLimitError } from '@/lib/socials/account-limit-outcome';
import { pickerActorOrRespond } from '@/lib/client-links/picker-auth';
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

const adminDb = getAdminDb();

/**
 * Normalize a LinkedIn account id for comparison. Older accounts were stored
 * with a URN id (`urn:li:person:ABC`) while the current callback stores the
 * bare `/v2/me` id (`ABC`). Strip the URN prefix so dedup matches across both.
 */
function stripLinkedInUrn(id: unknown): string {
  return String(id ?? '').replace(/^urn:li:(?:person|organization|organizationBrand):/, '');
}

interface LinkedInSessionData {
  platform: string;
  userId: string;
  // The member who started the connect; `userId` is the workspace owner, who
  // pays. Absent on a session minted before teams, where they are the same.
  actorId?: string;
  workspaceId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: Timestamp;
  accounts: Array<{
    id: string;
    name: string;
    handle?: string;
    type: 'personal' | 'organization';
    profileImageUrl?: string;
  }>;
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

    const sessionData = sessionDoc.data() as LinkedInSessionData | undefined;

    if (!sessionData) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Verify platform matches
    if (sessionData.platform !== 'linkedin') {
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

    // Normalize all account IDs to strings for consistent comparison
    const normalizedSelectedIds = selectedAccountIds.map(id => String(id));
    const normalizedAccounts = accounts.map(acc => ({
      ...acc,
      id: String(acc.id), // Ensure ID is always a string
    }));

    // Filter accounts to only selected ones
    const selectedAccounts = normalizedAccounts.filter((acc) => 
      normalizedSelectedIds.includes(acc.id)
    );

    console.log('[LinkedIn Select] Selected account IDs:', normalizedSelectedIds);
    console.log('[LinkedIn Select] Available accounts:', normalizedAccounts.map(a => ({ id: a.id, name: a.name, type: a.type })));
    console.log('[LinkedIn Select] Filtered selected accounts:', selectedAccounts.map(a => ({ id: a.id, name: a.name, type: a.type })));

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
    // answer: an account NOT in this set is an addition, and an addition past
    // the allowance must be parked whether it lands on a new document or an
    // old one.
    const existingLinkedInAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'linkedin')
      .get();

    const paidAccountIds = new Set(
      existingLinkedInAccounts.docs
        .filter(doc => isBillableAccount(doc.data()))
        .map(doc => stripLinkedInUrn(doc.data().accountId))
    );

    // Check social account limit before creating new accounts
    try {
      // Check if we're adding new accounts (not just reconnecting)
      const newAccounts = selectedAccounts.filter((acc: { id: string }) =>
        !paidAccountIds.has(stripLinkedInUrn(acc.id))
      );

      // Check limit for each new account (the function checks total count)
      // We need to verify we have enough slots for all new accounts
      if (newAccounts.length > 0) {
        await checkSocialAccountLimit(userId, newAccounts.length, 'linkedin', authenticatedUserId);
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
        await reportServerError(error, 'socials.linkedin_select.account_limit_check', {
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

    // Load all existing LinkedIn accounts for this owner/workspace once so we
    // can dedup tolerant of the URN-vs-bare accountId drift. (No isActive
    // filter — a reconnect target is often marked inactive after its token
    // expired, and we must still match it instead of creating a duplicate.)
    const existingForDedup = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'linkedin')
      .get();

    // Resolve the re-auth target doc when this session is a reconnect of a
    // specific account. Lets us update that exact doc even if its stored
    // accountId no longer matches what /v2/me returns.
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: sessionData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'linkedin',
    });
    let reauthConsumed = false;

    // Additions the allowance still covers go live now; only the rest are
    // parked. Read once, before the loop, because the loop's own writes would
    // move it.
    let freeSlots = pendingPayment ? await includedSlotsLeft(userId) : 0;

    // Sync selected accounts
    for (const account of selectedAccounts) {
      const accountId = String(account.id); // Ensure ID is always a string
      const accountType = account.type;

      console.log(`[LinkedIn Select] Processing account: ${accountId} (${account.name}, type: ${accountType})`);

      try {
        // Match an existing doc by accountId, tolerating URN-vs-bare drift.
        let existingDocId: string | null = null;
        for (const doc of existingForDedup.docs) {
          if (stripLinkedInUrn(doc.data().accountId) === stripLinkedInUrn(accountId)) {
            existingDocId = doc.id;
            break;
          }
        }

        // Re-auth fallback: if no id match, update the exact doc the user is
        // reconnecting (matched once, by account type) rather than duplicating.
        if (!existingDocId && reauthTarget && !reauthConsumed && reauthTarget.accountType === accountType) {
          existingDocId = reauthTarget.id;
          reauthConsumed = true;
        }

        const accountData: Record<string, unknown> = {
          workspaceId,
          accountId, // re-normalize the stored id to the current /v2/me value
          accountName: account.name,
          accountHandle: account.handle || account.name,
          accountType,
          profileImageUrl: account.profileImageUrl || null,
          isActive: true,
          lastSyncAt: Timestamp.now(),
          accessToken,
          expiresAt,
          tokenHealthStatus: 'healthy',
        };

        if (refreshToken) {
          accountData.refreshToken = refreshToken;
        }

        // Is this connection an addition, or a reconnect of something already
        // live? Exactly the question the limit check above asked, asked the
        // same way — anything else lets the two disagree, and the disagreement
        // is what shipped a free account: the check counted a dormant document
        // as new and charged for it, the write treated the same document as a
        // reconnect and activated it.
        let parking = pendingPayment && !paidAccountIds.has(stripLinkedInUrn(accountId));
        if (parking && freeSlots > 0) {
          freeSlots -= 1;
          parking = false;
        }

        if (existingDocId) {
          console.log(`[LinkedIn Select] Updating existing account: ${existingDocId} (${accountId})`);
          await adminDb.collection('social_accounts').doc(existingDocId).update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...(parking ? parkedAccountBillingFields() : reconnectedAccountBillingFields()),
          });
          if (parking) pendingAccountIds.push(existingDocId);
        } else {
          console.log(`[LinkedIn Select] Creating new account: ${accountId}`);
          const newAccountRef = await adminDb.collection('social_accounts').add({
            ownerId: userId,
            connectedBy: authenticatedUserId,
            platform: 'linkedin',
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
            ...(parking ? parkedAccountBillingFields() : {}),
          });
          if (parking) {
            pendingAccountIds.push(newAccountRef.id);
            createdAccountIds.push(newAccountRef.id);
          }
          console.log(`[LinkedIn Select] Successfully created account: ${accountId} (doc ID: ${newAccountRef.id})`);
        }
      } catch (accountError) {
        console.error(`[LinkedIn Select] Error processing account ${accountId}:`, accountError);
        // Continue with other accounts even if one fails
        throw accountError; // Re-throw to fail the whole operation
      }
    }

    // Update workspace settings to mark LinkedIn as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.linkedin': true,
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    await captureSocialConnected({
      // A client has no person of their own: the owner's, like the callbacks.
      userId: isClientActor(authenticatedUserId) ? userId : authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'linkedin',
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

        platform: 'linkedin',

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
        const params = new URLSearchParams({ paywall: pendingAccountIds[0], platform: 'linkedin' });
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
    return serverErrorResponse(error, 'api.socials.linkedin.select', {
      body: { error: 'Failed to connect accounts' },
    });
  }
}

