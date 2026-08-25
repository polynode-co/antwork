import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { getPlanLimits, type PlanType } from '@/lib/plan-limits';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { captureSocialConnected } from '@/lib/social-connect-analytics';

const adminDb = getAdminDb();

interface YouTubeSessionData {
  platform: string;
  userId: string;
  workspaceId: string;
  accessToken: string;
  refreshToken?: string | null;
  expiresAt?: admin.firestore.Timestamp;
  expiresIn?: number;
  accounts: Array<{
    id: string;
    name: string;
    handle?: string;
    type: 'personal';
    profileImageUrl?: string | null;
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

    const sessionData = sessionDoc.data() as YouTubeSessionData | undefined;

    if (!sessionData) {
      return NextResponse.json(
        { error: 'Invalid session data' },
        { status: 400 }
      );
    }

    // Verify platform matches
    if (sessionData.platform !== 'youtube') {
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
    try {
      // Check if we're adding new accounts (not just reconnecting)
      const existingYouTubeAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'youtube')
        .where('isActive', '==', true)
        .get();

      const existingAccountIds = new Set(existingYouTubeAccounts.docs.map(doc => {
        const data = doc.data();
        return data.accountId;
      }));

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
            : `You can only connect ${availableSlots} more account${availableSlots === 1 ? '' : 's'}. Please deselect some channels or upgrade your plan.`;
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

    // Re-auth target: when reconnecting a specific channel, update that exact
    // doc even if YouTube returns a different channel id (so posts don't orphan).
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: sessionData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'youtube',
    });
    let reauthConsumed = false;

    // Sync selected accounts
    for (const account of selectedAccounts) {
      const accountId = account.id;

      // Check if account already exists
      const existingAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'youtube')
        .where('accountId', '==', accountId)
        .limit(1)
        .get();

      // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
      // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
      // The actual access token will be refreshed automatically before it expires
      const accountExpiresAt = refreshToken
        ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
        : (expiresAt || admin.firestore.Timestamp.fromDate(new Date(Date.now() + 3600 * 1000))) // 1 hour default

      const accountData: Record<string, unknown> = {
        workspaceId,
        accountId, // re-normalize stored id to current value (matters on reauth)
        accountName: account.name,
        accountHandle: account.handle || account.id,
        accountType: 'personal',
        profileImageUrl: account.profileImageUrl || null,
        isActive: true,
        lastSyncAt: admin.firestore.Timestamp.now(),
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

      if (updateDocId) {
        // Update existing account
        await adminDb.collection('social_accounts').doc(updateDocId).update({
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
      } else {
        // Create new account
        await adminDb.collection('social_accounts').add({
          ownerId: userId,
          platform: 'youtube',
          ...accountData,
          connectedAt: admin.firestore.Timestamp.now(),
        });
      }
    }

    // Deactivate channels that are no longer selected
    const allYouTubeQuery = await adminDb
      .collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'youtube')
      .get();

    for (const accountDoc of allYouTubeQuery.docs) {
      const accountData = accountDoc.data();
      if (!selectedAccountIds.includes(accountData.accountId)) {
        // Channel no longer selected - mark as inactive
        await accountDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.Timestamp.now(),
        });
      }
    }

    // Update workspace settings to mark YouTube as connected
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.youtube': true,
      connectionsModifiedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

    // Clean up session data
    await adminDb.collection('oauth_sessions').doc(sessionId).delete();

    await captureSocialConnected({
      userId: authenticatedUserId,
      workspaceId: sessionData.workspaceId,
      platform: 'youtube',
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
    return serverErrorResponse(error, 'api.socials.youtube.select', {
      body: { error: 'Failed to connect accounts' },
    });
  }
}

