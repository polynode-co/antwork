import { Timestamp } from 'firebase-admin/firestore';
import type { SlackIdentity } from './api';

/**
 * A Slack user token does not expire (the app has token rotation off), but
 * the health check and token validation require an `expiresAt`. Far out, like
 * Discord's webhook placeholder; health reads the token itself (`auth.test`).
 */
export const SLACK_TOKEN_EXPIRY_PLACEHOLDER_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/**
 * The fields a Slack account's document carries from the consent: one
 * account per Slack workspace (team), named after it. The default channel is
 * not here: it is the channel of the last published post, so a reconnect
 * keeps it.
 */
export function slackAccountFields(input: {
  workspaceId: string;
  identity: Pick<SlackIdentity, 'userId' | 'teamId' | 'teamName' | 'teamUrl'>;
  accessToken: string;
}): Record<string, unknown> {
  return {
    workspaceId: input.workspaceId,
    accountId: input.identity.teamId,
    accountName: input.identity.teamName || 'Slack',
    // A Slack workspace has no handle worth an "@".
    accountHandle: '',
    accountType: 'organization',
    profileImageUrl: null,
    slackTeamId: input.identity.teamId,
    slackTeamName: input.identity.teamName,
    slackTeamUrl: input.identity.teamUrl,
    slackUserId: input.identity.userId,
    isActive: true,
    lastSyncAt: Timestamp.now(),
    accessToken: input.accessToken,
    refreshToken: null,
    expiresAt: Timestamp.fromMillis(Date.now() + SLACK_TOKEN_EXPIRY_PLACEHOLDER_MS),
    tokenHealthStatus: 'healthy',
  };
}
