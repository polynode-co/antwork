import { NextRequest, NextResponse } from 'next/server';
import { Timestamp } from 'firebase-admin/firestore';
import { connectActorId } from '@/lib/client-links/actor';
import { verifyConnectState } from '@/lib/socials/oauth-state';
import { respondToBadConnectState } from '@/lib/socials/bad-connect-state';
import { oncePerCode } from '@/lib/socials/callback-once';
import { getAdminDb } from '@/lib/firebase-admin';
import { captureSocialConnected, captureSocialConnectFailed, reportSocialCallbackError } from '@/lib/social-connect-analytics';
import { nameWorkspaceAfterAccount } from '@/lib/workspace-naming';
import { checkSocialAccountLimit, isAccountPaymentRequired, isSocialAccountLimitReached } from '@/lib/quota-helpers';
import { newAccountBillingFields, reconnectedAccountBillingFields } from '@/lib/socials/account-billing';
import { AccountCheckoutNeeded, gateReconnect, provisionPaidAccount } from '@/lib/socials/provision-over-allowance';
import { respondToConnectFailure, respondToProviderError } from '@/lib/socials/provider-error';
import { workspaceBillingOwner } from '@/lib/workspace-access';
import { canUsePlatformById } from '@/lib/platforms/gated-server';
import { SlackError, exchangeUserCode, slackAppConfig } from '@/lib/slack/api';
import { SlackPublishError, slackIdentity, slackPublishRedirectUri, type SlackIdentity } from '@/lib/platforms/slack/api';
import { slackAccountFields } from '@/lib/platforms/slack/connect';
import { legacySlackUpgrade } from '@/lib/platforms/slack/channels';

const adminDb = getAdminDb();

/**
 * Slack's redirect after the person's consent. One Antwork account is one
 * Slack workspace (team): this exchanges the code for the person's user
 * token, reads which team it is (`auth.test`), and writes that team's one
 * account in this Antwork workspace, creating it or putting the new token
 * on the one already there. No channel is picked here; each post names its
 * own (`slack/channels.ts`).
 *
 * The existing account is found by team id, so a reconnect, and a legacy
 * per-channel account from before 2026-11-05, keep their document id (posts
 * reference it); a legacy one is upgraded in the same write.
 */
export const GET = oncePerCode('slack', handleCallback);

async function handleCallback(request: NextRequest) {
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
    const { workspaceId } = stateData;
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
    try {
      ({ accessToken } = await exchangeUserCode(config, code, slackPublishRedirectUri()));
      identity = await slackIdentity(accessToken);
    } catch (slackError) {
      // error-reporting: log-only — Slack refusing the code is a failed
      // connect the user retries, recorded by `respondToConnectFailure`.
      if (slackError instanceof SlackError || slackError instanceof SlackPublishError) {
        console.warn('Slack connect failed:', slackError.message);
        return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_auth_failed' });
      }
      throw slackError;
    }
    if (!identity.teamId) {
      return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_auth_failed' });
    }

    try {
      const accountData = slackAccountFields({ workspaceId, identity, accessToken });
      const existingAccounts = await adminDb.collection('social_accounts')
        .where('workspaceId', '==', workspaceId)
        .where('ownerId', '==', userId)
        .where('platform', '==', 'slack')
        .where('slackTeamId', '==', identity.teamId)
        .limit(1)
        .get();
      const existing = existingAccounts.empty ? null : existingAccounts.docs[0];

      if (existing) {
        // A reconnect is free only when the account is already paid for
        // (see youtube/callback).
        const gated = await gateReconnect({
          userId,
          actorId,
          workspaceId,
          platform: 'slack',
          accountFields: accountData,
          existingAccountId: existing.id,
        });
        if (gated) return gated;
        // A legacy per-channel account keeps its channel as the default.
        const upgrade = legacySlackUpgrade(existing.data() as Record<string, string>);
        await adminDb.collection('social_accounts').doc(existing.id).update({
          ...accountData,
          ...(upgrade
            ? {
                defaultChannelId: upgrade.defaultChannelId,
                defaultChannelName: upgrade.defaultChannelName,
                slackLegacyChannelId: upgrade.slackLegacyChannelId,
              }
            : {}),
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
        isReconnect: !!existing,
        via: 'oauth_callback',
      });
      await nameWorkspaceAfterAccount(workspaceId);

      return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?success=slack_connected`);
    } catch (connectError) {
      // error-reporting: log-only — every branch below is a product outcome
      // with its own event: billed, refused, or a retryable connect failure.
      if (connectError instanceof AccountCheckoutNeeded) {
        return provisionPaidAccount({
          userId,
          workspaceId,
          platform: 'slack',
          accountFields: connectError.accountFields,
        });
      }
      if (isSocialAccountLimitReached(connectError)) {
        await captureSocialConnectFailed({ userId, workspaceId, platform: 'slack', reason: 'account_limit_reached' });
        return NextResponse.redirect(`${process.env.APP_URL}/workspace/${workspaceId}/connections?error=${connectError.code}`);
      }
      console.error('Error connecting a Slack workspace:', connectError);
      return respondToConnectFailure({ platform: 'slack', workspaceId, userId, code: 'slack_connection_failed' });
    }
  } catch (error) {
    console.error('Error in Slack OAuth callback:', error);
    await reportSocialCallbackError({ error, platform: 'slack', stage: 'callback' });
    return respondToConnectFailure({ platform: 'slack', state, code: 'connection_failed' });
  }
}
