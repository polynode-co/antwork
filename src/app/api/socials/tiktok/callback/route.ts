import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { isReconnectTarget, reconnectWrongAccountUrl, resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import {
  captureSocialConnected,
  captureSocialConnectFailed,
  redirectWithConnectFailure,
} from '@/lib/social-connect-analytics'
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import { accountLimitErrorCode } from '@/lib/quota-helpers';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';

const adminDb = getAdminDb();

export const GET = oncePerCode('tiktok', handleCallback);

async function handleCallback(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // Handle OAuth errors
  if (error) {
    return respondToProviderError({
      platform: 'tiktok',
      state,
      error,
      failureCode: 'tiktok_auth_failed',
    });
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=missing_parameters`
    );
  }

  try {
    // Signed state we minted in /connect; a forged or expired one is
    // refused before any account is written.
    const stateData = verifyConnectState<{ workspaceId: string; userId: string; onboarding?: boolean; reauthAccountId?: string }>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('tiktok', state);
    }
    const { workspaceId, onboarding } = stateData;
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const clientId = process.env.TIKTOK_CLIENT_ID;
    const clientSecret = process.env.TIKTOK_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/tiktok/callback`;

    if (!clientId || !clientSecret) {
      return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'tiktok_config_missing' });
    }

    // Exchange authorization code for access token
    // TikTok uses OAuth 2.0 token endpoint
    // Docs: https://developers.tiktok.com/doc/tiktok-api-v2-get-access-token/
    const tokenResponse = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        client_key: clientId,
        client_secret: clientSecret,
        code,
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenResponse.ok) {
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'tiktok',
        userId,
        workspaceId,
      });
    }

    const tokenData = await tokenResponse.json();
    
    // TikTok API response structure
    const access_token = tokenData.data?.access_token || tokenData.access_token;
    const refresh_token = tokenData.data?.refresh_token || tokenData.refresh_token;
    const expires_in = tokenData.data?.expires_in || tokenData.expires_in;

    if (!access_token) {
      console.error('No access token in TikTok response:', tokenData);
      return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'no_access_token' });
    }

    // Get TikTok user information
    // Docs: https://developers.tiktok.com/doc/tiktok-api-v2-get-user-info/
    // TikTok API v2 requires GET method with fields parameter in query string
    // Only request fields available with user.info.basic scope:
    // - open_id: User's unique identifier
    // - avatar_url: User's profile picture
    // - display_name: User's display name
    const fields = ['open_id', 'avatar_url', 'display_name'].join(',');
    const userResponse = await fetch(
      `https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields)}`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${access_token}`,
        },
      }
    );

    if (!userResponse.ok) {
      const errorText = await userResponse.text();
      console.error('Failed to fetch TikTok user info:', errorText);
      return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'user_info_fetch_failed' });
    }

    const userData = await userResponse.json();
    
    // TikTok API response structure
    const userInfo = userData.data?.user || userData.user;
    if (!userInfo) {
      console.error('No user info in TikTok response:', userData);
      return respondToConnectFailure({ platform: 'tiktok', workspaceId, userId, code: 'no_user_info' });
    }

    const userId_tiktok = userInfo.open_id || userInfo.id;
    // Use display_name as username since we only have basic info scope
    // If display_name is not available, fallback to a generated username
    const username = userInfo.display_name || (userId_tiktok ? `TikTok User ${String(userId_tiktok).slice(0, 8)}` : 'TikTok User');
    const originalAvatarUrl = userInfo.avatar_url;

    // Re-auth target: the exact doc being reconnected, so posts bound to it
    // don't orphan.
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'tiktok',
    });

    // TikTok signed in as someone else (#3523). It connects whichever account
    // is logged in to TikTok in this browser, so another account connected
    // here was refreshed while the one being reconnected stayed broken, or the
    // target took the other account's open_id and token and its posts went
    // out there. Nothing is written; Connections names both. Only the open_id
    // counts: the display name is not unique.
    if (reauthTarget && !isReconnectTarget(reauthTarget, { id: String(userId_tiktok) })) {
      console.warn(`[tiktok] reconnect of ${reauthTarget.id} came back signed in as another account; nothing written`);
      return redirectWithConnectFailure({
        userId,
        workspaceId,
        platform: 'tiktok',
        reason: 'reconnect_wrong_account',
        redirectUrl: reconnectWrongAccountUrl({ workspaceId, platform: 'tiktok', target: reauthTarget, signedInAs: [username] }),
      });
    }

    // Download and store the profile image in Firebase Storage
    // This prevents 403 errors when the original CDN URL expires
    const avatarUrl = await storeSocialProfileImage(
      originalAvatarUrl,
      workspaceId,
      'tiktok',
      userId_tiktok
    );

    // Check if account already exists
    const existingAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'tiktok')
      .where('accountId', '==', userId_tiktok)
      .limit(1)
      .get();

    // TikTok access tokens expire in 24 hours (86400 seconds) - this is fixed by TikTok API
    // Refresh tokens last 1 year - we'll use those for automatic refresh
    // IMPORTANT: Store the REFRESH TOKEN expiration (1 year), not the access token expiration (24 hours)
    // The access token is automatically refreshed daily, so users don't need to worry about it
    // Users only need to reconnect when the refresh token expires (after 1 year)
    const expiresAt = Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)); // 1 year for refresh token
    
    console.log(`TikTok token info: access token expires in ${expires_in || 86400} seconds (${((expires_in || 86400) / 3600).toFixed(1)} hours). Refresh token valid for 1 year. Setting expiresAt to 1 year (refresh token lifetime).`);

    const accountData: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountId: userId_tiktok, // re-normalize stored id to current value (matters on reauth)
      accountName: username,
      accountHandle: `@${username}`,
      accountType: 'personal',
      profileImageUrl: avatarUrl,
      isActive: true,
      lastSyncAt: Timestamp.now(),
      accessToken: access_token,
      expiresAt: expiresAt, // Always set expiration
      tokenHealthStatus: 'healthy',
    };

    // Always store refresh token if provided (TikTok provides refresh tokens that last 1 year)
    if (refresh_token) {
      accountData.refreshToken = refresh_token;
      console.log('✓ TikTok refresh token stored (valid for 1 year)');
    } else {
      console.warn('⚠️ TikTok did not provide a refresh token - user will need to reconnect in 24 hours');
    }

    let accountDocId: string;

    // A plain connect (not a reconnect) that came back as an account already
    // live here: TikTok connects whoever is logged in to it in this browser,
    // so the user who wanted another account got the same one again. It is
    // still refreshed, but the redirect and the AI's connect record say so
    // instead of a plain "connected".
    const alreadyConnected =
      !stateData.reauthAccountId && !existingAccounts.empty && existingAccounts.docs[0].get('isActive') === true;

    if (!existingAccounts.empty || reauthTarget) {
      // Update existing account (reconnection - update connectedAt). A
      // reconnect lands on its target, checked above to be this account.
      accountDocId = reauthTarget?.id ?? existingAccounts.docs[0].id;
      // A reconnect is free only when the account is ALREADY being paid for.
      // This branch used to skip the allowance entirely, so a document the user
      // had disconnected, abandoned a checkout on, or never paid for came back
      // live for nothing. `gateReconnect` answers with `null` when it is free
      // and owns the write when it is not.
      const gated = await gateReconnect({
        userId,
        actorId,
        workspaceId,
        platform: 'tiktok',
        accountFields: accountData,
        existingAccountId: accountDocId,
      });
      if (gated) return gated;
      await adminDb.collection('social_accounts').doc(accountDocId).update({
        ...accountData,
        connectedAt: Timestamp.now(),
        ...reconnectedAccountBillingFields(),
      });
    } else {
      // Check social account limit before creating new account
      try {
        const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
        await checkSocialAccountLimit(userId, 1, 'tiktok', actorId);
      } catch (limitError) {
        // error-reporting: log-only — both branches below are product
        // outcomes, not defects: either the user is billed for this account
        // or they are refused, and each emits its own event.
        //
        // Per-account billing: the allowance is a price, not a wall. Park the
        // account and send them to checkout instead of refusing.
        if (isAccountPaymentRequired(limitError)) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'tiktok',
            accountFields: accountData,
          });
        }
        // error-reporting: log-only — a plan-limit refusal answered with a 403 —
        // a product outcome, not a defect
        // A stable code, not the thrown prose. `SocialsTab` used to sniff this
        // message for the substring "social account limit", which meant the
        // refusal could never be translated without breaking the match.
        await captureSocialConnectFailed({
          userId,
          workspaceId,
          platform: 'tiktok',
          reason: 'account_limit_reached',
        });
        return NextResponse.redirect(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${accountLimitErrorCode(limitError)}`
        );
      }

      // Create new account
      const newAccountRef = await adminDb.collection('social_accounts').add({
        ownerId: userId,
        connectedBy: actorId,
        platform: 'tiktok',
        connectedAt: Timestamp.now(),
        ...accountData,
        ...newAccountBillingFields(),
      });
      accountDocId = newAccountRef.id;
    }

    // Update workspace settings to mark TikTok as connected and auto-select the account
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.tiktok': true,
      'settings.selectedSocialAccounts.tiktok': [accountDocId],
      connectionsModifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
    });

    // Redirect based on onboarding flag
    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'tiktok',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
      ...(alreadyConnected ? { connectedNote: 'same_account_again' as const } : {}),
    })
    await nameWorkspaceAfterAccount(workspaceId);

    const already = alreadyConnected ? `&already=${encodeURIComponent(username)}` : '';
    const redirectPath = onboarding
      ? `/workspace/${workspaceId}/analytics?success=tiktok_connected${already}`
      : `/workspace/${workspaceId}/connections?success=tiktok_connected${already}`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in TikTok OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'tiktok', stage: 'callback' });
    // Both tiers, as facebook does: the $exception above is for the stack, this
    // is the outcome in the connect funnel.
    return respondToConnectFailure({ platform: 'tiktok', state, code: 'connection_failed' });
  }
}

