import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { YOUTUBE_CHANNEL_RECOVERY } from '@/lib/socials/youtube-channel-recovery';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { captureSocialConnected, captureSocialConnectFailed } from '@/lib/social-connect-analytics'
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { checkSocialAccountLimit, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { isAccountPaymentRequired } from '@/lib/quota-helpers';
import {
  AccountCheckoutNeeded,
  gateReconnect,
  provisionPaidAccount,
} from '@/lib/socials/provision-over-allowance';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // Handle OAuth errors
  if (error) {
    return respondToProviderError({
      platform: 'youtube',
      state,
      error,
      failureCode: 'youtube_auth_failed',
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
      return respondToBadConnectState('youtube', state);
    }
    const { workspaceId, onboarding } = stateData;
    // A client link's connect is `client:<linkId>`; the state's userId is then the owner.
    const actorId = connectActorId(stateData);
    // Members are free: the workspace owner pays for every account, so billing,
    // the allowance and the duplicate checks below all run as the owner. The
    // signed-in member who connected it is `connectedBy`.
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const clientId = process.env.YOUTUBE_CLIENT_ID;
    const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
    const redirectUri = `${process.env.APP_URL}/api/socials/youtube/callback`;

    if (!clientId || !clientSecret) {
      return respondToConnectFailure({ platform: 'youtube', workspaceId, userId, code: 'youtube_config_missing' });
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
      return respondToTokenExchangeFailure({
        status: tokenResponse.status,
        body: await tokenResponse.text(),
        platform: 'youtube',
        userId,
        actorId,
        workspaceId,
      });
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
      return respondToConnectFailure({ platform: 'youtube', workspaceId, userId, code: 'channel_fetch_failed' });
    }

    const channelData = await channelResponse.json();
    
    if (!channelData.items || channelData.items.length === 0) {
      // A Google account with no channel, or the wrong one of several.
      // Connections answers it with the channel-recovery panel, not a toast.
      return respondToConnectFailure({
        platform: 'youtube',
        workspaceId,
        userId,
        code: 'no_channel_found',
        recoveryShown: YOUTUBE_CHANNEL_RECOVERY,
      });
    }

    // YouTube access tokens expire in 1 hour, but refresh tokens don't expire
    // Since we have auto-refresh, set expiresAt to a long time (1 year) for tracking
    // The actual access token will be refreshed automatically before it expires
    const expiresAt = refresh_token
      ? Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
      : (expires_in 
          ? Timestamp.fromDate(new Date(Date.now() + expires_in * 1000))
          : null);

    console.log(`YouTube token info: access token expires in ${expires_in || 3600} seconds (${((expires_in || 3600) / 3600).toFixed(1)} hours). Refresh token valid indefinitely - auto-refresh enabled.`);

    // Prepare channels array for selection page
    // Download and store profile images in Firebase Storage to prevent 403 errors when CDN URLs expire
    const accounts = await Promise.all(
      channelData.items.map(async (channel: { id: string; snippet: { title: string; customUrl?: string; thumbnails?: { high?: { url?: string }; default?: { url?: string } } } }) => {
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
          // The channel's @handle (snippet.customUrl). This used to store the
          // channel ID, which the composer then showed as the account's handle.
          handle: channel.snippet.customUrl || channel.id,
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
      actorId,
      workspaceId,
      accessToken: access_token,
      refreshToken: refresh_token || null,
      expiresAt,
      expiresIn: expires_in,
      accounts,
      onboarding: onboarding || false,
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };
    if (typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId) {
      sessionData.reauthAccountId = stateData.reauthAccountId;
    }

    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);
    // The provider came back; what is left is our picker. Walking away from it
    // is still an abandon, but the sweep reports it at the `picker` stage.
    await markConnectAttemptsAtPicker({ userId, platform: 'youtube' });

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
          ? Timestamp.fromDate(new Date(Date.now() + 365 * 24 * 60 * 60 * 1000)) // 1 year
          : (expiresAt || Timestamp.fromDate(new Date(Date.now() + 3600 * 1000))) // 1 hour default

        const accountData: Record<string, unknown> = {
          workspaceId,
          accountName: firstAccount.name,
          accountHandle: firstAccount.handle || firstAccount.id,
          accountType: 'personal',
          profileImageUrl: firstAccount.profileImageUrl || null,
          isActive: true,
          lastSyncAt: Timestamp.now(),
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
            actorId,
            workspaceId,
            platform: 'youtube',
            accountFields: accountData,
            existingAccountId: existingAccounts.docs[0].id,
          });
          if (gated) return gated;
          // Update existing account
          await adminDb.collection('social_accounts').doc(existingAccounts.docs[0].id).update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...reconnectedAccountBillingFields(),
          });
        } else {
          // This branch had NO limit check. `youtube/select` enforced one, but
          // the single-channel onboarding auto-connect bypassed it entirely.
          try {
            await checkSocialAccountLimit(userId, 1, 'youtube', actorId);
          } catch (limitError) {
            // Re-thrown carrying the payload: the handler that can open a
            // checkout is the outer catch, which cannot see `accountData`.
            if (isAccountPaymentRequired(limitError)) {
              throw new AccountCheckoutNeeded(accountData as Record<string, unknown>);
            }
            throw limitError;
          }

          // Create new account
          await adminDb.collection('social_accounts').add({
            workspaceId,
            ownerId: userId,
            connectedBy: actorId,
            platform: 'youtube',
            accountId,
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
          });
        }

        // Update workspace settings to mark YouTube as connected
        await adminDb.collection('workspaces').doc(workspaceId).update({
          'settings.socialMediaConnections.youtube': true,
          connectionsModifiedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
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
        await nameWorkspaceAfterAccount(workspaceId);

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
        if (isSocialAccountLimitReached(autoConnectError)) {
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
        return respondToConnectFailure({ platform: 'youtube', workspaceId, userId, code: 'youtube_connection_failed' });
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
    // Both tiers, as facebook does: the $exception above is for the stack, this
    // is the outcome in the connect funnel.
    return respondToConnectFailure({ platform: 'youtube', state, code: 'connection_failed' });
  }
}





