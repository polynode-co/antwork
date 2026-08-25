import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { getPlanLimits, type PlanType } from '@/lib/plan-limits';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { captureSocialConnected } from '@/lib/social-connect-analytics';

const adminDb = getAdminDb();

interface FacebookSessionData {
  platform: string;
  userId: string;
  workspaceId: string;
  accessToken: string;
  expiresAt?: admin.firestore.Timestamp;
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
  onboarding?: boolean;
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

    // Check social account limit before creating new accounts
    // Also track which accounts were already connected before this OAuth session
    // This prevents deactivating accounts that were already connected
    const existingFacebookAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('isActive', '==', true)
      .get();

    const existingAccountIds = new Set(existingFacebookAccounts.docs.map(doc => {
      const data = doc.data();
      return String(data.accountId);
    }));

    try {

      const newAccounts = selectedAccounts.filter((acc: { id: string }) => 
        !existingAccountIds.has(acc.id)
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

        // null = unlimited (paid tier). `getPlanLimits` falls back to
        // PLAN_LIMITS.pro for unknown plan strings — needed because legacy
        // user docs can still hold pre-rename values like 'solo' (renamed
        // to 'pro' in c97bbe53). Direct indexing would crash here.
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

    // Get app-scoped user ID from session (stored during OAuth callback)
    const appScopedUserId = sessionData?.appScopedUserId || null;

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
        lastSyncAt: admin.firestore.Timestamp.now(),
        accessToken: account.accessToken,
        expiresAt,
        tokenHealthStatus: 'healthy',
        // Store the main user access token (long-lived) for future API calls and token refresh
        mainAccessToken: accessToken,
        // Store app-scoped user ID for data deletion matching
        // Meta sends this ID in deletion requests, not the Page ID
        appScopedUserId: appScopedUserId,
      };

      if (!existingAccounts.empty) {
        // Update existing account
        await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
      } else {
        // Create new account
        await adminDb.collection('social_accounts').add({
          workspaceId,
          ownerId: userId,
          platform: 'facebook',
          accountId,
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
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
      // 3. AND it was NOT already connected before this OAuth session (not in existingAccountIds)
      // This prevents deactivating accounts that were already connected before this session
      if (sessionAccountIds.has(accountId) && 
          !selectedAccountIds.includes(accountId) &&
          !existingAccountIds.has(accountId)) {
        // Page was in this session but no longer selected - mark as inactive
        // Only deactivate if it wasn't already connected before this session
        await accountDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.Timestamp.now(),
        });
      }
    }

    // Update workspace settings to mark Facebook as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.facebook': true,
      connectionsModifiedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    await captureSocialConnected({
      userId: authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'facebook',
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
    return serverErrorResponse(error, 'api.socials.facebook.select', {
      body: { error: 'Failed to connect accounts' },
    });
  }
}

