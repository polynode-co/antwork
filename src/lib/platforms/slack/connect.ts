import { Timestamp } from 'firebase-admin/firestore';
import { slackAccountName, type SlackChannel, type SlackIdentity } from './api';

/**
 * A Slack user token does not expire (the app has token rotation off), but
 * the health check and token validation require an `expiresAt`. Far out, like
 * Discord's webhook placeholder; health reads the token itself (`auth.test`).
 */
export const SLACK_TOKEN_EXPIRY_PLACEHOLDER_MS = 10 * 365 * 24 * 60 * 60 * 1000;

/** One channel as the picker shows it: `#general`, under it the Slack workspace. */
export interface SlackPickerChannel {
  id: string;
  name: string;
  handle: string;
  type: 'page';
  profileImageUrl: null;
  isPrivate: boolean;
}

export function toPickerChannels(channels: SlackChannel[], teamName: string): SlackPickerChannel[] {
  return channels.map((c) => ({
    id: c.id,
    name: `#${c.name}`,
    handle: teamName,
    type: 'page',
    profileImageUrl: null,
    isPrivate: c.isPrivate,
  }));
}

/** The fields a connected channel's document carries, from the consent and the pick. */
export function slackAccountFields(input: {
  workspaceId: string;
  channel: { id: string; name: string };
  identity: Pick<SlackIdentity, 'userId' | 'teamId' | 'teamName' | 'teamUrl'>;
  accessToken: string;
}): Record<string, unknown> {
  const channelName = input.channel.name.replace(/^#/, '');
  return {
    workspaceId: input.workspaceId,
    accountId: input.channel.id,
    accountName: slackAccountName(channelName, input.identity.teamName),
    // A channel has no handle; the name already says `#channel · Workspace`.
    accountHandle: '',
    accountType: 'page',
    profileImageUrl: null,
    slackChannelName: channelName,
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
