import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureSocialConnected, captureSocialConnectFailed, reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { markConnectAttemptsAtPicker } from '@/lib/socials/connect-attempts';
import { checkSocialAccountLimit, isAccountPaymentRequired, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { AccountCheckoutNeeded, gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { canUsePlatformById } from '@/lib/platforms/gated-server';
import { SlackError, exchangeUserCode, slackAppConfig } from '@/lib/slack/api';
import {
  SlackPublishError,
  listMemberChannels,
  slackIdentity,
  slackPublishRedirectUri,
  type SlackChannel,
  type SlackIdentity,
} from '@/lib/platforms/slack/api';
import { slackAccountFields, toPickerChannels } from '@/lib/platforms/slack/connect';

const adminDb = getAdminDb();

/**
 * Slack's redirect after the person's consent. Exchanges the code for their
 * user token, lists the channels they are a member of, and hands them to the
 * picker on Connections, as Google Business Profile does with locations.
 *
 * Two cases skip the picker: a reconnect of a channel that is still in the
 * list (the new token goes onto that account), and a first connect during
 * onboarding with exactly one channel.
 */
export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const error = searchParams.get('error');

  // `access_denied` (Cancel on Slack's screen) is a declined connect, not an `$exception`.
  if (error) {
    return respondToProviderError({ platform: 'slack', state, error, failureCode: 'slack_auth_failed' });
  }
  if (!code || !state) {
    return NextResponse.redirect(`${process.env.APP_URL}/home?error=missing_parameters`);
  }

  try {
    const stateData = verifyConnectState<{ workspaceId: string; userId: string; onboarding?: boolean; reauthAccountId?: string }>(state);
    if (!stateData || !stateData.workspaceId || !stateData.userId) {
      return respondToBadConnectState('slack', state);
    }
    const { workspaceId, onboarding } = stateData;
    const actorId = connectActorId(stateData);
    // The connect route refused anyone else; checked again before the code is spent.
    if (!(await canUsePlatformById('slack', actorId))) {
      return respondToConnectFailure({ platform: 'slack', workspaceId, userId: stateData.userId, code: 'platform_unavailable' });
    }
    // Members are free: the workspace owner pays for every account (see youtube/callback).
    const userId = await workspaceBillingOwner(workspaceId, actorId);

    const config = slackAppConfig();
    if (!config) {
      return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_config_missing' });
    }

    let accessToken: string;
    let identity: SlackIdentity;
    let channels: SlackChannel[];
    try {
      ({ accessToken } = await exchangeUserCode(config, code, slackPublishRedirectUri()));
      identity = await slackIdentity(accessToken);
      channels = await listMemberChannels(accessToken);
    } catch (slackError) {
      // error-reporting: log-only — Slack refusing the code or the listing is
      // a failed connect the user retries, recorded by `respondToConnectFailure`.
      if (slackError instanceof SlackError || slackError instanceof SlackPublishError) {
        console.warn('Slack connect failed:', slackError.message);
        return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_channels_fetch_failed' });
      }
      throw slackError;
    }

    if (channels.length === 0) {
      return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'no_slack_channels_found' });
    }

    // Straight to an account, no picker: a first connect during onboarding
    // with one channel (as Google Business Profile does), or a reconnect of a
    // channel the person can still post in, which keeps that document.
    let autoChannel: SlackChannel | undefined;
    let reauthDocId: string | null = null;
    if (stateData.reauthAccountId) {
      const target = await adminDb.collection('social_accounts').doc(stateData.reauthAccountId).get();
      const targetData = target.exists ? target.data() : undefined;
      if (targetData?.platform === 'slack' && targetData.workspaceId === workspaceId) {
        autoChannel = channels.find((c) => c.id === targetData.accountId);
        if (autoChannel) reauthDocId = target.id;
      }
    } else if (onboarding && channels.length === 1) {
      autoChannel = channels[0];
    }

    if (autoChannel) {
      try {
        const accountData = slackAccountFields({ workspaceId, channel: autoChannel, identity, accessToken });
        const existingAccounts = await adminDb.collection('social_accounts')
          .where('workspaceId', '==', workspaceId)
          .where('ownerId', '==', userId)
          .where('platform', '==', 'slack')
          .where('accountId', '==', autoChannel.id)
          .limit(1)
          .get();
        const existingId = reauthDocId ?? (existingAccounts.empty ? null : existingAccounts.docs[0].id);

        if (existingId) {
          // A reconnect is free only when the account is already paid for
          // (see youtube/callback).
          const gated = await gateReconnect({
            userId,
            actorId,
            workspaceId,
            platform: 'slack',
            accountFields: accountData,
            existingAccountId: existingId,
          });
          if (gated) return gated;
          await adminDb.collection('social_accounts').doc(existingId).update({
            ...accountData,
            connectedAt: Timestamp.now(),
            ...reconnectedAccountBillingFields(),
          });
        } else {
          try {
            await checkSocialAccountLimit(userId, 1, 'slack', actorId);
          } catch (limitError) {
            // Re-thrown carrying the payload for the catch below, which opens the checkout.
            if (isAccountPaymentRequired(limitError)) {
              throw new AccountCheckoutNeeded(accountData);
            }
            throw limitError;
          }
          await adminDb.collection('social_accounts').add({
            ownerId: userId,
            connectedBy: actorId,
            platform: 'slack',
            ...accountData,
            connectedAt: Timestamp.now(),
            ...newAccountBillingFields(),
          });
        }

        await adminDb.collection('workspaces').doc(workspaceId).update({
          'settings.socialMediaConnections.slack': true,
          connectionsModifiedAt: Timestamp.now(),
          updatedAt: Timestamp.now(),
        });

        await captureSocialConnected({
          userId,
          workspaceId,
          platform: 'slack',
          isReconnect: !!stateData.reauthAccountId,
          via: 'oauth_callback',
        });
        await nameWorkspaceAfterAccount(workspaceId);

        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?success=slack_connected`);
      } catch (autoConnectError) {
        // error-reporting: log-only — every branch below is a product outcome
        // with its own event: billed, refused, or a retryable connect failure.
        if (autoConnectError instanceof AccountCheckoutNeeded) {
          return provisionPaidAccount({
            userId,
            workspaceId,
            platform: 'slack',
            accountFields: autoConnectError.accountFields,
          });
        }
        if (isSocialAccountLimitReached(autoConnectError)) {
          await captureSocialConnectFailed({ userId, workspaceId, platform: 'slack', reason: 'account_limit_reached' });
          return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${autoConnectError.code}`);
        }
        console.error('Error auto-connecting a Slack channel:', autoConnectError);
        return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_connection_failed' });
      }
    }

    const sessionId = `slack_${Date.now()}_${Math.random().toString(36).substring(2, 15)}`;
    const sessionData: Record<string, unknown> = {
      platform: 'slack',
      userId,
      actorId,
      workspaceId,
      accessToken,
      slackUserId: identity.userId,
      slackTeamId: identity.teamId,
      slackTeamName: identity.teamName,
      slackTeamUrl: identity.teamUrl,
      accounts: toPickerChannels(channels, identity.teamName),
      onboarding: onboarding || false,
      createdAt: Timestamp.now(),
      expiresAtTimestamp: Timestamp.fromDate(new Date(Date.now() + 10 * 60 * 1000)), // 10 minutes
    };
    if (typeof stateData.reauthAccountId === 'string' && stateData.reauthAccountId) {
      sessionData.reauthAccountId = stateData.reauthAccountId;
    }
    await adminDb.collection('oauth_sessions').doc(sessionId).set(sessionData);
    await markConnectAttemptsAtPicker({ userId, platform: 'slack' });

    // The picker is a modal on Connections (see linkedin/callback).
    return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?select=slack&sessionId=${sessionId}`);
  } catch (error) {
    console.error('Error in Slack OAuth callback:', error);
    await reportSocialCallbackError({ error, platform: 'slack', stage: 'callback' });
    return respondToConnectFailure({ platform: 'slack', state, code: 'connection_failed' });
  }
}
