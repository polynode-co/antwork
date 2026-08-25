import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { getPlanLimits, type PlanType } from '@/lib/plan-limits';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { captureSocialConnected } from '@/lib/social-connect-analytics';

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
  workspaceId: string;
  accessToken: string;
  refreshToken?: string;
  expiresAt?: admin.firestore.Timestamp;
  accounts: Array<{
    id: string;
    name: string;
    handle?: string;
    type: 'personal' | 'organization';
    profileImageUrl?: string;
  }>;
  onboarding?: boolean;
  reauthAccountId?: string;
  expiresAtTimestamp?: admin.firestore.Timestamp;
}

export async function POST(request: NextRequest) {
  try {
    // Use verifyAuthOrRespond instead of verifyAuthAndSubscription
    // because users connect social accounts during onboarding BEFORE they have a subscription
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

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
    if (sessionData.userId !== authenticatedUserId) {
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

    // Check social account limit before creating new accounts
    try {
      // Check if we're adding new accounts (not just reconnecting)
      const existingLinkedInAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'linkedin')
        .where('isActive', '==', true)
        .get();

      const existingAccountIds = new Set(
        existingLinkedInAccounts.docs.map(doc => stripLinkedInUrn(doc.data().accountId))
      );

      const newAccounts = selectedAccounts.filter((acc: { id: string }) =>
        !existingAccountIds.has(stripLinkedInUrn(acc.id))
      );

      // Check limit for each new account (the function checks total count)
      // We need to verify we have enough slots for all new accounts
      if (newAccounts.length > 0) {
        const { getAdminDb } = await import('@/lib/firebase-admin');
        const adminDbForCheck = getAdminDb();
        
        // Get current total count of active social accounts
        const allAccountsSnapshot = await adminDbForCheck
          .collection('social_accounts')
          .where('ownerId', '==', userId)
          .where('isActive', '==', true)
          .get();
        
        const currentCount = allAccountsSnapshot.size;
        
        // Get user's plan and subscription status to determine limit
        const userDoc = await adminDbForCheck.collection('users').doc(userId).get();
        const userData = userDoc.data();
        const userPlan = (userData?.plan as PlanType) || 'pro';
        // Check subscription status (single source of truth for onboarding completion)
        const subscriptionStatus = userData?.subscriptionStatus as string | undefined;
        const hasSubscription = subscriptionStatus === 'active' || subscriptionStatus === 'trialing';

        // null = unlimited (paid tier).
        // `getPlanLimits` falls back to PLAN_LIMITS.pro when the stored plan
        // value isn't a known PlanType — necessary because legacy user docs
        // can still hold pre-rename values like 'solo' (renamed to 'pro' in
        // commit c97bbe53). Direct PLAN_LIMITS[userPlan] would crash with
        // "Cannot read properties of undefined (reading 'socialAccounts')".
        const limit = hasSubscription ? getPlanLimits(userPlan).socialAccounts : 5; // 5 during onboarding

        if (limit !== null && currentCount + newAccounts.length > limit) {
          const availableSlots = limit - currentCount;
          const errorMessage = onboarding
            ? `You have reached the limit of 5 social accounts during onboarding. You can connect more accounts after completing setup from your workspace settings.`
            : `You can only connect ${availableSlots} more account${availableSlots === 1 ? '' : 's'}. Please deselect some accounts or upgrade your plan.`;
          return NextResponse.json(
            { error: errorMessage, code: 'social_account_limit_reached' },
            { status: 403 }
          );
        }
      }
    } catch (error) {
      // error-reporting: log-only — a plan-limit refusal answered with a 403 — a
      // product outcome, not a defect
      const errorMessage = error instanceof Error ? error.message : 'Social account limit reached';
      return NextResponse.json(
        { error: errorMessage, code: 'limit_check_failed' },
        { status: 403 }
      );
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
          lastSyncAt: admin.firestore.Timestamp.now(),
          accessToken,
          expiresAt,
          tokenHealthStatus: 'healthy',
        };

        if (refreshToken) {
          accountData.refreshToken = refreshToken;
        }

        if (existingDocId) {
          console.log(`[LinkedIn Select] Updating existing account: ${existingDocId} (${accountId})`);
          await adminDb.collection('social_accounts').doc(existingDocId).update({
            ...accountData,
            connectedAt: admin.firestore.Timestamp.now(),
          });
        } else {
          console.log(`[LinkedIn Select] Creating new account: ${accountId}`);
          const newAccountRef = await adminDb.collection('social_accounts').add({
            ownerId: userId,
            platform: 'linkedin',
            ...accountData,
            connectedAt: admin.firestore.Timestamp.now(),
          });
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
      connectionsModifiedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    await captureSocialConnected({
      userId: authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'linkedin',
      // The picker is only reachable from a fresh connect, never from
      // the reconnect button, which auto-connects in the callback.
      isReconnect: false,
      via: 'account_select',
      accountCount: selectedAccounts.length,
    });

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

