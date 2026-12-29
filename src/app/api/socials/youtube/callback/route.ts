import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { YOUTUBE_CHANNEL_RECOVERY } from '@/lib/socials/youtube-channel-recovery';
import { youtubePermissionsMissing } from '@/lib/socials/youtube-permissions-missing';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { storeSocialProfileImage } from '@/lib/storage-admin';
import { captureSocialConnected, redirectWithConnectFailure } from '@/lib/social-connect-analytics'
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { checkSocialAccountLimit } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { reconnectRequiresPayment } from '@/lib/socials/provision-over-allowance';
import { isReconnectTarget, reconnectWrongAccountUrl, resolveReauthTargetDoc } from '@/lib/socials/reauth-target';
import { youtubeConnectedPath } from '@/lib/socials/youtube-direct-connect';
import { respondToTokenExchangeFailure } from '@/lib/socials/token-exchange-failure';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { reconnectedYouTubeFields } from '@/lib/youtube-data/stamp';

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
      // A YouTube permission left unticked on Google's screen: retrying the
      // same way fails again, so the message says to tick every one.
      if (youtubePermissionsMissing({ grantedScope: tokenData.scope, status: channelResponse.status, body: errorText })) {
        return respondToConnectFailure({ platform: 'youtube', workspaceId, userId, code: 'youtube_permissions_missing' });
      }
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

    // One channel, and it fits the plan: connect it here, no picker (#3330).
    //
    // `channels.list?mine=true` returns only the channel picked on Google's
    // own chooser, so our picker could only ever show that one channel, ticked,
    // repeating a choice the user had just made. It stays for the one case it
    // explains something: a connect past the allowance, where the picker shows
    // the price or the refusal. A second channel is a second connect
    // ("Connect another channel"), which shows Google's chooser again.
    //
    // Mirrors `youtube/select`'s write for one channel: the same membership
    // predicate (`reconnectRequiresPayment` reads `isBillableAccount`), the
    // same reauth target, the same `same_channel_again` note for the AI.
    if (accounts.length === 1) {
      const channel = accounts[0];
      const reauthAccountId =
        typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId
          ? stateData.reauthAccountId
          : null;

      const existingAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'youtube')
        .where('accountId', '==', channel.id)
        .limit(1)
        .get();
      const existingDoc = existingAccounts.empty ? null : existingAccounts.docs[0];

      // Re-auth target: when reconnecting a specific channel, update that exact
      // doc (so posts don't orphan).
      const reauthTarget = await resolveReauthTargetDoc(adminDb, {
        reauthAccountId,
        workspaceId,
        userId,
        platform: 'youtube',
      });

      // Google's chooser picked another channel (#3523). Another channel
      // connected here was refreshed while the one being reconnected stayed
      // broken, or the target took the other channel's id and token and its
      // videos went out there. Nothing is written; Connections names both.
      if (reauthTarget && !isReconnectTarget(reauthTarget, { id: channel.id, handle: channel.handle })) {
        console.warn(`[youtube] reconnect of ${reauthTarget.id} came back as another channel; nothing written`);
        return redirectWithConnectFailure({
          userId,
          workspaceId,
          platform: 'youtube',
          reason: 'reconnect_wrong_account',
          redirectUrl: reconnectWrongAccountUrl({ workspaceId, platform: 'youtube', target: reauthTarget, signedInAs: [channel.handle || channel.name] }),
        });
      }
      const updateDocId = reauthTarget?.id ?? existingDoc?.id ?? null;

      // Does it fit? A document already paid for is free to reconnect; any
      // other connect needs a slot inside the allowance.
      let fits = false;
      try {
        if (updateDocId) {
          fits = !(await reconnectRequiresPayment({
            userId,
            actorId,
            existingAccountId: updateDocId,
            platform: 'youtube',
          }));
        } else {
          await checkSocialAccountLimit(userId, 1, 'youtube', actorId);
          fits = true;
        }
      } catch {
        // error-reporting: log-only — over the allowance, refused by the plan,
        // or the check failed: the picker below runs the same check, says the
        // price or the limit, and reports a check that failed.
        fits = false;
      }

      if (fits) {
        const sameChannelAgain = !reauthAccountId && existingDoc?.data().isActive === true;

        const accountData: Record<string, unknown> = {
          workspaceId,
          accountId: channel.id, // re-normalize stored id to current value (matters on reauth)
          accountName: channel.name,
          accountHandle: channel.handle || channel.id,
          accountType: 'personal',
          profileImageUrl: channel.profileImageUrl || null,
          isActive: true,
          lastSyncAt: Timestamp.now(),
          accessToken: access_token,
          refreshToken: refresh_token || null,
          expiresAt: expiresAt || Timestamp.fromDate(new Date(Date.now() + 3600 * 1000)),
          tokenHealthStatus: 'healthy',
        };

        if (updateDocId) {
          const existingRef = adminDb.collection('social_accounts').doc(updateDocId);
          await existingRef.update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...reconnectedAccountBillingFields(),
            ...reconnectedYouTubeFields((await existingRef.get()).data()),
          });
        } else {
          await adminDb.collection('social_accounts').add({
            ownerId: userId,
            connectedBy: actorId,
            platform: 'youtube',
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
          });
        }

        await adminDb.collection('workspaces').doc(workspaceId).update({
          'settings.socialMediaConnections.youtube': true,
          connectionsModifiedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        await captureSocialConnected({
          userId,
          workspaceId,
          platform: 'youtube',
          isReconnect: Boolean(reauthAccountId),
          via: 'oauth_callback',
          accountCount: 1,
          ...(sameChannelAgain ? { connectedNote: 'same_channel_again' as const } : {}),
        });
        await nameWorkspaceAfterAccount(workspaceId);

        return NextResponse.redirect(
          `${process.env.APP_URL}${youtubeConnectedPath({ workspaceId, channelName: channel.name, sameChannelAgain })}`
        );
      }
    }

    // Generate a unique session ID for storing temporary OAuth data
    const sessionId = `youtube_${Date.now()}_${randomUUID()}`;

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

    // Past the allowance, or (never seen) more than one channel: the picker,
    // a modal on Connections, explains the price or the limit. See the same
    // note in linkedin/callback.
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
