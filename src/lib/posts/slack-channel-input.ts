import type { SocialAccount } from '@/types/database';
import {
  listSlackChannelsCached,
  matchSlackChannel,
  slackChannelInstruction,
  slackDefaultChannel,
  type SlackChannelRef,
} from '@/lib/platforms/slack/channels';
import type { SlackChannel } from '@/lib/platforms/slack/api';

/**
 * A Slack post's channel as a caller names it (MCP `slack_channel`, the
 * API's `options.slack.channel`, the composer's pick): an id or `#name`,
 * checked against the channels the account's person is a member of, the
 * way `validateBoardChoice` checks a Pinterest board.
 *
 * When Slack cannot be asked, an id is accepted as given (the publisher
 * reports a wrong one, and blocking a draft on an outage is worse); a name
 * cannot be resolved without the list, so it is refused.
 */

type Json = Record<string, unknown>;
type SlackAccountLike = Pick<SocialAccount, 'id' | 'accessToken'> &
  Partial<Pick<SocialAccount, 'accountId' | 'defaultChannelId' | 'defaultChannelName' | 'slackChannelName' | 'slackLegacyChannelId'>>;

const CHANNEL_ID = /^[CG][A-Z0-9]{6,}$/;

/** The channels, or null when Slack could not be asked. */
export async function slackChannelsFor(account: SlackAccountLike): Promise<SlackChannel[] | null> {
  try {
    return await listSlackChannelsCached(account);
  } catch (error) {
    // error-reporting: log-only — Slack refusing the listing (revoked token,
    // outage) is relayed as "could not be loaded", not a defect.
    console.warn('[slack-channel-input] channel listing failed:', error instanceof Error ? error.message : error);
    return null;
  }
}

const brief = (channels: SlackChannel[]) => channels.map((c) => ({ id: c.id, name: `#${c.name}` }));

/** The channel to store on the post, or a refusal carrying the real list so the caller retries in one hop. */
export async function resolveSlackChannelChoice(
  account: SlackAccountLike,
  input: string,
  caller: 'mcp' | 'api' = 'mcp',
): Promise<{ channel: SlackChannelRef } | ({ error: string; message: string } & Json)> {
  const channels = await slackChannelsFor(account);
  if (channels === null) {
    const raw = input.trim();
    if (CHANNEL_ID.test(raw)) return { channel: { id: raw, name: '' } };
    return {
      error: 'unknown_slack_channel',
      message: `Slack's channels could not be loaded right now, so '${input}' could not be looked up. Pass the channel id instead, or try again.`,
    };
  }
  const match = matchSlackChannel(channels, input);
  if (match) return { channel: { id: match.id, name: match.name } };
  return {
    error: 'unknown_slack_channel',
    message:
      caller === 'api'
        ? `'${input}' is not a channel the person who connected this Slack account is a member of.`
        : `'${input}' is not a channel the person who connected this Slack account is a member of. Use an id or #name from \`slackChannels\`.`,
    slackChannels: brief(channels),
  };
}

/**
 * The `slackChannels` block for get_post_context and a draft's result: the
 * channels, the default a post without its own goes to, and what to do.
 */
export async function slackChannelContext(account: SlackAccountLike): Promise<Json> {
  const channels = await slackChannelsFor(account);
  const fallback = slackDefaultChannel(account);
  return {
    slackChannels: channels === null ? null : brief(channels),
    defaultSlackChannel: fallback ? { id: fallback.id, name: fallback.name ? `#${fallback.name}` : null } : null,
    slackChannelInstruction: slackChannelInstruction(channels, fallback),
    ...(channels === null ? { slackChannelsError: "Slack's channels could not be loaded right now." } : {}),
  };
}
