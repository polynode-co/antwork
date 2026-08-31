import { refreshTokenCeilingFrom } from '@/lib/socials/refresh-token-ceiling';
import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { getPinterestApiBaseUrl } from '@/lib/platforms';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics'
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { newAccountBillingFields } from '@/lib/socials/account-billing';
import { gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { AccountPaymentRequiredError } from '@/lib/quota-helpers';
import { accountLimitErrorCode } from '@/lib/quota-helpers';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // Handle OAuth errors
  if (error) {
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (e) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state:', e);
    }
    const redirectUrl = workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=pinterest_auth_failed`
      : `${process.env.APP_URL}/home?error=pinterest_auth_failed`;
    return NextResponse.redirect(redirectUrl);
  }

  if (!code || !state) {
    return NextResponse.redirect(
      `${process.env.APP_URL}/home?error=missing_parameters`
    );
  }

  try {
    // Decode state to get workspaceId, userId, and onboarding flag
    const stateData = JSON.parse(
      Buffer.from(state, 'base64url').toString('utf-8')
    );
    const { workspaceId, userId, onboarding } = stateData;

    const clientId = process.env.PINTEREST_CLIENT_ID;
    const clientSecret = process.env.PINTEREST_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/pinterest/callback`;

    if (!clientId || !clientSecret) {
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=pinterest_config_missing`
      );
    }

    // Exchange authorization code for access token
    // Pinterest OAuth 2.0 token endpoint
    // Docs: https://developers.pinterest.com/docs/api/v5/#tag/oauth2
    // Pinterest uses Basic Authentication with client_id:client_secret
    const basicAuth = Buffer.from(
      `${clientId}:${clientSecret}`
    ).toString('base64');
    const apiBaseUrl = getPinterestApiBaseUrl();

    const tokenResponse = await fetch(`${apiBaseUrl}/v5/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': `Basic ${basicAuth}`,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('Pinterest token exchange failed:', {
        status: tokenResponse.status,
        statusText: tokenResponse.statusText,
        error: errorData,
        redirectUri: redirectUri,
      });
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=token_exchange_failed`
      );
    }

    const tokenData = await tokenResponse.json();
    
    const access_token = tokenData.access_token;
    const refresh_token = tokenData.refresh_token;
    const expires_in = tokenData.expires_in;

    if (!access_token) {
      console.error('No access token in Pinterest response:', tokenData);
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=no_access_token`
      );
    }

    // Log token response for debugging
    console.log('Pinterest token response:', {
      hasAccessToken: !!access_token,
      hasRefreshToken: !!refresh_token,
      expires_in: expires_in,
      expires_in_hours: expires_in ? (expires_in / 3600).toFixed(2) : 'not provided',
      expires_in_days: expires_in ? (expires_in / 86400).toFixed(2) : 'not provided',
    });

    // Get Pinterest user information
    // Docs: https://developers.pinterest.com/docs/api/v5/#operation/user_account/get
    const userApiBaseUrl = getPinterestApiBaseUrl();
    const userResponse = await fetch(
      `${userApiBaseUrl}/v5/user_account`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${access_token}`,
        },
      }
    );

    if (!userResponse.ok) {
      const errorText = await userResponse.text();
      console.error('Failed to fetch Pinterest user info:', errorText);
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=user_info_fetch_failed`
      );
    }

    const userData = await userResponse.json();

    const userId_pinterest = userData.username || userData.id || `pinterest_${Date.now()}`;
    const username = userData.username || 'Pinterest User';
    const originalProfileImageUrl = userData.profile_image;

    // Download and store the profile image in Firebase Storage
    // This prevents 403 errors when the original CDN URL expires
    const profileImageUrl = await storeSocialProfileImage(
      originalProfileImageUrl,
      workspaceId,
      'pinterest',
      userId_pinterest
    );

    // Get user's boards to use the first board as default
    // Docs: https://developers.pinterest.com/docs/api/v5/#operation/boards/list
    // Note: We no longer store a default board ID during connection
    // Users will select a board in the compose sidebar when creating posts

    // Check if account already exists
    const existingAccounts = await adminDb.collection('social_accounts')
      .where('workspaceId', '==', workspaceId)
      .where('ownerId', '==', userId)
      .where('platform', '==', 'pinterest')
      .where('accountId', '==', userId_pinterest)
      .limit(1)
      .get();

    // Pinterest tokens are designed to be permanent, but the API may return expires_in
    // If expires_in is 0, negative, or very small (< 1 hour), treat as permanent/long-lived
    // If expires_in is not provided, set to 1 year (Pinterest tokens don't expire by default)
    // If expires_in is valid and reasonable, use it
    // Calculate expiresAt right before storing to ensure accurate timing
    const now = Date.now();
    let expiresAt: admin.firestore.Timestamp;
    
    if (expires_in && expires_in > 3600) {
      // Valid expiration time (more than 1 hour)
      const expirationDate = new Date(now + expires_in * 1000);
      expiresAt = admin.firestore.Timestamp.fromDate(expirationDate);
      console.log(`Pinterest token expires in ${expires_in} seconds (${(expires_in / 86400).toFixed(1)} days)`);
      console.log(`Calculated expiresAt: ${expirationDate.toISOString()}, current time: ${new Date(now).toISOString()}`);
    } else {
      // Pinterest tokens are permanent by design - set to 1 year to track but they won't actually expire
      // Refresh tokens last indefinitely, so we can always refresh
      const oneYearFromNow = now + 365 * 24 * 60 * 60 * 1000;
      expiresAt = admin.firestore.Timestamp.fromDate(new Date(oneYearFromNow));
      if (expires_in !== undefined) {
        console.log(`Pinterest returned expires_in=${expires_in} (${expires_in < 3600 ? 'very short' : 'invalid'}), treating as permanent token (1 year expiration set for tracking)`);
      } else {
        console.log('Pinterest did not return expires_in, treating as permanent token (1 year expiration set for tracking)');
      }
    }

    const accountData: Record<string, unknown> = {
      workspaceId: workspaceId,
      accountId: userId_pinterest, // re-normalize stored id to current value (matters on reauth)
      accountName: username,
      accountHandle: `@${username}`,
      accountType: 'personal',
      profileImageUrl: profileImageUrl,
      isActive: true,
      lastSyncAt: admin.firestore.Timestamp.now(),
      accessToken: access_token,
      expiresAt: expiresAt, // Always set expiration
      // The one-year wall, which `expiresAt` above is not: that is the access
      // token and every refresh rolls it forward. Pinterest does not extend a
      // refresh token by using it, so this is the date the user has to act.
      refreshTokenExpiresAt: (() => {
        const ceiling = refreshTokenCeilingFrom('pinterest', new Date(now));
        return ceiling ? admin.firestore.Timestamp.fromDate(ceiling) : null;
      })(),
      tokenHealthStatus: 'healthy',
    };

    // Always store refresh token if provided (Pinterest provides refresh tokens for token renewal)
    if (refresh_token) {
      accountData.refreshToken = refresh_token;
      console.log('✓ Pinterest refresh token stored');
    } else {
      console.warn('⚠️ Pinterest did not provide a refresh token');
    }

    // Use the user's Pinterest ID as accountId
    const accountIdToStore = userId_pinterest;
    
    // Note: We no longer store a default board ID during connection
    // Users will select a board in the compose sidebar when creating posts

    // Re-auth target: update the exact doc being reconnected even if Pinterest
    // returns a different user id, so posts bound to it don't orphan.
    const reauthTarget = await resolveReauthTargetDoc(adminDb, {
      reauthAccountId: stateData.reauthAccountId,
      workspaceId,
      userId,
      platform: 'pinterest',
    });

    let accountDocId: string;

    if (!existingAccounts.empty || reauthTarget) {
      // Update existing account (reconnection - update connectedAt)
      accountDocId = !existingAccounts.empty ? existingAccounts.docs[0].id : reauthTarget!.id;

      // A reconnect is free only when the account is ALREADY being paid for.
      // This branch used to skip the allowance entirely, so a document the user
      // had disconnected, abandoned a checkout on, or never paid for came back
      // live for nothing. `gateReconnect` answers with `null` when it is free
      // and owns the write when it is not.
      const gated = await gateReconnect({
        userId,
        workspaceId,
        platform: 'pinterest',
        accountFields: { ...accountData, expiresAt },
        existingAccountId: accountDocId,
      });
      if (gated) return gated;

      // Explicitly set expiresAt to ensure it's not overwritten
      const updatePayload = {
        ...accountData,
        expiresAt: expiresAt, // Explicitly set to ensure correct value
        connectedAt: admin.firestore.Timestamp.now(),
      };
      
      await adminDb.collection('social_accounts').doc(accountDocId).update(updatePayload);
      
      // Verify what was actually stored by reading it back
      const verifyDoc = await adminDb.collection('social_accounts').doc(accountDocId).get();
      const verifyData = verifyDoc.data();
      if (verifyData?.expiresAt && verifyData?.connectedAt) {
        const storedExpiresAt = verifyData.expiresAt as admin.firestore.Timestamp;
        const storedConnectedAt = verifyData.connectedAt as admin.firestore.Timestamp;
        const daysDifference = (storedExpiresAt.toMillis() - storedConnectedAt.toMillis()) / (1000 * 60 * 60 * 24);
        console.log(`✓ Updated Pinterest account ${accountDocId} - expiresAt: ${storedExpiresAt.toDate().toISOString()}, connectedAt: ${storedConnectedAt.toDate().toISOString()}, difference: ${daysDifference.toFixed(2)} days`);
        
        if (Math.abs(daysDifference - 30) > 0.1) {
          console.warn(`⚠️ Warning: expiresAt is not ~30 days after connectedAt. Expected ~30 days, got ${daysDifference.toFixed(2)} days`);
        }
      } else {
        console.error(`✗ Verification failed - expiresAt or connectedAt not found in stored document`);
      }
    } else {
      // Check social account limit before creating new account
      try {
        const { checkSocialAccountLimit } = await import('@/lib/quota-helpers');
        await checkSocialAccountLimit(userId, 1, 'pinterest');
      } catch (limitError) {
        // error-reporting: log-only — both branches below are product
        // outcomes, not defects: either the user is billed for this account
        // or they are refused, and each emits its own event.
        //
        // Per-account billing: the allowance is a price, not a wall. Park the
        // account and send them to checkout instead of refusing.
        if (limitError instanceof AccountPaymentRequiredError) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'pinterest',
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
          platform: 'pinterest',
          reason: 'account_limit_reached',
        });
        return NextResponse.redirect(
          `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${accountLimitErrorCode(limitError)}`
        );
      }

      // Create new account
      console.log(`Creating new Pinterest account, expiresAt will be: ${expiresAt.toDate().toISOString()}`);
      const newAccountRef = await adminDb.collection('social_accounts').add({
        workspaceId: workspaceId,
        ownerId: userId,
        platform: 'pinterest',
        accountId: accountIdToStore, // Using user's Pinterest ID as accountId
        connectedAt: admin.firestore.Timestamp.now(),
        ...accountData,
        ...newAccountBillingFields(),
      });
      accountDocId = newAccountRef.id;
      console.log(`✓ Created Pinterest account ${accountDocId} with expiresAt: ${expiresAt.toDate().toISOString()}`);
    }

    // Update workspace settings to mark Pinterest as connected and auto-select the account
    await adminDb.collection('workspaces').doc(workspaceId).update({
      'settings.socialMediaConnections.pinterest': true,
      'settings.selectedSocialAccounts.pinterest': [accountDocId],
      connectionsModifiedAt: admin.firestore.Timestamp.now(),
      updatedAt: admin.firestore.Timestamp.now(),
    });

    // Redirect based on onboarding flag
    await captureSocialConnected({
      userId,
      workspaceId,
      platform: 'pinterest',
      isReconnect: !!stateData.reauthAccountId,
      via: 'oauth_callback',
    })

    const redirectPath = onboarding
      ? `/workspace/${workspaceId}/analytics?success=pinterest_connected`
      : `/workspace/${workspaceId}/connections?success=pinterest_connected`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in Pinterest OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'pinterest', stage: 'callback' });
    let workspaceId = '';
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
        workspaceId = decoded.workspaceId || '';
      }
    } catch (err) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    const redirectUrl = workspaceId
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
      : `${process.env.APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}

