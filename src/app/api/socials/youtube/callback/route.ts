import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics'
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { checkSocialAccountLimit, SocialAccountLimitReachedError } from '@/lib/quota-helpers';
import { newAccountBillingFields } from '@/lib/socials/account-billing';
import { AccountPaymentRequiredError } from '@/lib/quota-helpers';
import {
  AccountCheckoutNeeded,
  gateReconnect,
  provisionPaidAccount,
} from '@/lib/socials/provision-over-allowance';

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
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=youtube_auth_failed`
      : `${process.env.APP_URL}/home?error=youtube_auth_failed`;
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

    const clientId = process.env.YOUTUBE_CLIENT_ID;
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/youtube/callback`;

    if (!clientId || !clientSecret) {
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=youtube_config_missing`
      );
    }

    // Exchange authorization code for access token
    const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
      }),
    });

    if (!tokenResponse.ok) {
      const errorData = await tokenResponse.text();
      console.error('YouTube token exchange failed:', errorData);
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=token_exchange_failed`
      );
    }

    const tokenData = await tokenResponse.json();
    const { access_token, refresh_token, expires_in } = tokenData;

    // Get YouTube channel information
    const channelResponse = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true',
      {
        headers: {
          Authorization: `Bearer ${access_token}`,
        },
      }
    );

    if (!channelResponse.ok) {
      const errorText = await channelResponse.text();
      console.error('Failed to fetch YouTube channel:', errorText);
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=channel_fetch_failed`
      );
    }

    const channelData = await channelResponse.json();
    
    if (!channelData.items || channelData.items.length === 0) {
      return NextResponse.redirect(
        `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=no_channel_found`
      );
    }

    // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
    // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
    // The actual access token will be refreshed automatically before it expires
    const expiresAt = refresh_token
      ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
      : (expires_in 
          ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + expires_in * 1000))
          : null);

    console.log(`YouTube token info: access token expires in ${expires_in || 3600} seconds (${((expires_in || 3600) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - auto-refresh enabled.`);

    // Prepare channels array for selection page
    // Download and store profile images in Firebase Storage to prevent 403 errors when CDN URLs expire
    const accounts = await Promise.all(
      channelData.items.map(async (channel: { id: string; snippet: { title: string; thumbnails?: { high?: { url?: string }; default?: { url?: string } } } }) => {
        const originalProfileImageUrl = channel.snippet.thumbnails?.high?.url || channel.snippet.thumbnails?.default?.url || null;
        const storedProfileImageUrl = await storeSocialProfileImage(
          originalProfileImageUrl,
          workspaceId,
          'youtube',
          channel.id
        );
        return {
          id: channel.id,
          name: channel.snippet.title,
          handle: channel.id,
          type: 'personal',
          profileImageUrl: storedProfileImageUrl || null,
        };
      })
    );

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `youtube_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;

    // Store OAuth data temporarily in Firestore (expires in 10 minutes).
    // See linkedin/callback for the reauthAccountId rationale.
    const sessionData: Record<string, unknown> = {
      platform: 'youtube',
      userId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in,
      accounts,
      onboarding: onboarding || false,
      createdAt: admin.firestore.Timestamp.now(),
      expiresAtTimestamp: admin.firestore.Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };
    if (typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId) {
      sessionData.reauthAccountId = stateData.reauthAccountId;
    }

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);

    // Redirect to account selection page (onboarding or workspace)
    const isOnboarding = onboarding || false;

    // During onboarding, automatically connect the first account ONLY if there's just one channel
    // If there are multiple channels, redirect to select page so user can choose
    if (isOnboarding && accounts.length === 1) {
      try {
        const firstAccount = accounts[0];
        const accountId = firstAccount.id;

        // Check if account already exists
        const existingAccounts = await adminDb.collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('platform', '==', 'youtube')
          .where('accountId', '==', accountId)
          .limit(1)
          .get();

        // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
        const accountExpiresAt = refresh_token
          ? admin.firestore.Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
          : (expiresAt || admin.firestore.Timestamp.fromDate(new Date(Date.now() + 3600 * 1000))) // 1 hour default

        const accountData: Record<string, unknown> = {
          workspaceId,
          accountName: firstAccount.name,
          accountHandle: firstAccount.handle || firstAccount.id,
          accountType: 'personal',
          profileImageUrl: firstAccount.profileImageUrl || null,
          isActive: true,
          lastSyncAt: admin.firestore.Timestamp.now(),
          accessToken: access_token,
          refreshToken: refresh_token || null,
          expiresAt: accountExpiresAt,
          tokenHealthStatus: 'healthy',
        };

        if (!existingAccounts.empty) {
          // A reconnect is free only when the account is ALREADY being paid
          // for. This branch used to skip the allowance entirely, so a document
          // the user had disconnected, abandoned a checkout on, or never paid
          // for came back live for nothing. `gateReconnect` answers with `null`
          // when it is free and owns the write when it is not.
          const gated = await gateReconnect({
            userId,
            workspaceId,
            platform: 'youtube',
            accountFields: accountData,
            existingAccountId: existingAccounts.docs[0].id,
          });
          if (gated) return gated;
          // Update existing account
          await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
            ...accountData,
            connectedAt: admin.firestore.Timestamp.now(),
          });
        } else {
          // This branch had NO limit check. `youtube/select` enforced one, but
          // the single-channel onboarding auto-connect bypassed it entirely.
          try {
            await checkSocialAccountLimit(userId, 1, 'youtube');
          } catch (limitError) {
            // Re-thrown carrying the payload: the handler that can open a
            // checkout is the outer catch, which cannot see `accountData`.
            if (limitError instanceof AccountPaymentRequiredError) {
              throw new AccountCheckoutNeeded(accountData as Record<string, unknown>);
            }
            throw limitError;
          }

          // Create new account
          await adminDb.collection('social_accounts').add({
            workspaceId,
            ownerId: userId,
            platform: 'youtube',
            accountId,
            ...accountData,
            connectedAt: admin.firestore.Timestamp.now(),
            ...newAccountBillingFields(),
          });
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
          userId,
          workspaceId,
          platform: 'youtube',
          isReconnect: !!stateData.reauthAccountId,
          via: 'oauth_callback',
        })

        // Redirect back to onboarding with success
        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/analytics?success=youtube_connected`);
      } catch (autoConnectError) {
        // error-reporting: log-only — every branch below is a product outcome
        // with its own event: billed, refused, or a retryable connect failure.
        //
        // Per-account billing: park the account and send them to checkout.
        if (autoConnectError instanceof AccountCheckoutNeeded) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'youtube',
            accountFields: autoConnectError.accountFields,
          });
        }
        // error-reporting: log-only — both branches below emit
        // `captureSocialConnectFailed`, which is the right tier: the user lands
        // back with the account unconnected, an outcome to count rather than a
        // defect to fix.
        //
        // A plan refusal is not a connection failure and must not be labelled
        // as one — the reason feeds the funnel.
        if (autoConnectError instanceof SocialAccountLimitReachedError) {
          await captureSocialConnectFailed({
            userId,
            workspaceId,
            platform: 'youtube',
            reason: 'account_limit_reached',
          });
          return NextResponse.redirect(
            `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${autoConnectError.code}`
          );
        }
        // error-reporting: log-only — `captureSocialConnectFailed` below is the
        // product event for this, which is the right tier for a connection the
        // user can simply retry.
        console.error('Error auto-connecting YouTube account during onboarding:', autoConnectError);
        await captureSocialConnectFailed({
          userId,
          workspaceId,
          platform: 'youtube',
          reason: 'youtube_connection_failed',
        })

        // Redirect back to onboarding with error if auto-connect fails
        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=youtube_connection_failed`);
      }
    }

    // For workspace flow OR onboarding with multiple channels, redirect to select page
    // The select page will redirect back to onboarding after selection if onboarding flag is set
    // The picker is a modal on Connections now, not a route of its own. See
    // the same note in linkedin/callback.
    const redirectPath = `/workspace/${workspaceId}/connections?select=youtube&sessionId=${sessionId}`;
    return NextResponse.redirect(`${process.env.APP_URL}${redirectPath}`);
  } catch (error) {
    console.error('Error in YouTube OAuth callback:', error);
    await reportSocialCallbackError({ error: error, platform: 'youtube', stage: 'callback' });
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
    // Try to get onboarding flag from state for better error redirect
    let isOnboarding = false;
    try {
      if (state) {
        const decoded = JSON.parse(Buffer.from(state, 'base64url').toString('utf-8'));
        isOnboarding = decoded.onboarding || false;
      }
    } catch (err) {
      // error-reporting: log-only — the state blob is only read to pick a nicer
      // redirect; the error redirect below works without it
      console.error('Failed to decode state in error handler:', err);
    }
    
    const redirectUrl = isOnboarding
      ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
      : workspaceId
        ? `${process.env.APP_URL}/workspace/${workspaceId}/connections?error=connection_failed`
        : `${process.env.APP_URL}/home?error=connection_failed`;
    return NextResponse.redirect(redirectUrl);
  }
}





