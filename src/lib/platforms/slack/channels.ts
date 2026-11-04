import type { SocialAccount } from '@/types/database';
import { listMemberChannels, type SlackChannel } from './api';

/**
 * One Slack account is one Slack workspace; the channel is chosen per post,
 * as a Pinterest pin's board is (`pinterest/boards.ts`).
 *
 *   the post      `platformMetadata[<account doc id>] = { channelId, channelName }`
 *   the account   `defaultChannelId` / `defaultChannelName`: the channel its
 *                 last published post went to; a post with no channel of its
 *                 own goes there
 *   neither       refused at dispatch, `slack_channel_required`
 *
 * Accounts connected before 2026-11-05 were one channel each: `accountId`
 * was the channel id and `slackChannelName` its name, with no default. Such a
 * doc is read as a workspace account whose default is that channel
 * (`slackDefaultChannel`), so its posts keep going where they went, and the
 * next reconnect or publish writes it in the new shape (`legacySlackUpgrade`).
 */

export interface SlackChannelRef {
  id: string;
  name: string;
}

/** A Slack conversation id: public `C…`, private `G…` (older) or `C…`. */
const CHANNEL_ID = /^[CG][A-Z0-9]{6,}$/;

export const SLACK_CHANNEL_REQUIRED = 'slack_channel_required';
export const NO_SLACK_CHANNEL_MESSAGE =
  'Pick a Slack channel for this post: it has none, and this Slack account has no default channel yet. ' +
  'Choose one in the post settings, then publish again.';

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The channel this post names, from its `platformMetadata` entry, or null. */
export function chosenSlackChannel(platformMetadata: unknown, accountDocId: string | null | undefined): SlackChannelRef | null {
  if (!accountDocId || !isObject(platformMetadata)) return null;
  const entry = platformMetadata[accountDocId];
  if (!isObject(entry) || typeof entry.channelId !== 'string' || !entry.channelId) return null;
  return { id: entry.channelId, name: typeof entry.channelName === 'string' ? entry.channelName : '' };
}

type DefaultSource = Partial<Pick<SocialAccount, 'accountId' | 'defaultChannelId' | 'defaultChannelName' | 'slackChannelName' | 'slackLegacyChannelId'>>;

/** Whether this doc is a pre-2026-11-05 per-channel account, never upgraded. */
export function isLegacySlackAccount(account: DefaultSource): boolean {
  return !account.defaultChannelId && !!account.slackChannelName && CHANNEL_ID.test(account.accountId ?? '');
}

/** The account's default channel: its stored default, or a legacy account's own channel. */
export function slackDefaultChannel(account: DefaultSource | null | undefined): SlackChannelRef | null {
  if (!account) return null;
  if (account.defaultChannelId) return { id: account.defaultChannelId, name: account.defaultChannelName ?? '' };
  if (isLegacySlackAccount(account)) return { id: account.accountId!, name: account.slackChannelName! };
  return null;
}

/**
 * The channel a post published before ids carried one went to: a legacy
 * account's own channel, kept as `slackLegacyChannelId` once upgraded so a
 * later default does not move old posts' links and deletes. Null otherwise.
 */
export function slackLegacyChannelId(account: DefaultSource | null | undefined): string | null {
  if (!account) return null;
  if (account.slackLegacyChannelId) return account.slackLegacyChannelId;
  return isLegacySlackAccount(account) ? account.accountId! : null;
}

/** Where this post goes: its own channel, else the account's default, else nowhere. */
export function effectiveSlackChannel(
  account: (DefaultSource & { id?: string }) | null | undefined,
  platformMetadata: unknown,
  accountDocId?: string | null,
): SlackChannelRef | null {
  return chosenSlackChannel(platformMetadata, accountDocId ?? account?.id) ?? slackDefaultChannel(account);
}

/**
 * The write that turns a legacy per-channel doc into a workspace account,
 * keeping its id (posts reference it): named after the Slack workspace, keyed
 * by the team id, its old channel the default. Null when there is nothing to do.
 */
export function legacySlackUpgrade(
  account: DefaultSource & Partial<Pick<SocialAccount, 'slackTeamId' | 'slackTeamName' | 'accountName'>>,
): Json | null {
  if (!isLegacySlackAccount(account)) return null;
  return {
    defaultChannelId: account.accountId,
    defaultChannelName: account.slackChannelName,
    slackLegacyChannelId: account.accountId,
    ...(account.slackTeamId ? { accountId: account.slackTeamId } : {}),
    ...(account.slackTeamName ? { accountName: account.slackTeamName } : {}),
  };
}

/** `#Launch`, `launch` or `C0123ABC` against the listed channels, by id first, then name (case-insensitive). */
export function matchSlackChannel(channels: SlackChannel[], input: string): SlackChannel | null {
  const raw = input.trim();
  if (!raw) return null;
  const byId = channels.find((c) => c.id === raw);
  if (byId) return byId;
  const name = raw.replace(/^#/, '').toLowerCase();
  return channels.find((c) => c.name.toLowerCase() === name) ?? null;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; channels: SlackChannel[] }>();

/**
 * The channels the account's person is a member of, live from Slack and kept
 * a minute per account, so a composer opening and an MCP draft right after
 * do not each page through `users.conversations`.
 */
export async function listSlackChannelsCached(
  account: Pick<SocialAccount, 'id' | 'accessToken'>,
  now = Date.now(),
): Promise<SlackChannel[]> {
  const hit = cache.get(account.id);
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.channels;
  if (!account.accessToken) throw new Error('Slack account has no token (401)');
  const channels = await listMemberChannels(account.accessToken);
  cache.set(account.id, { at: now, channels });
  return channels;
}

/** Tests only. */
export function clearSlackChannelCache(): void {
  cache.clear();
}

/** What the model or the API is told about a Slack account's channels: the list, the default, and what to do. */
export function slackChannelInstruction(channels: SlackChannel[] | null, fallback: SlackChannelRef | null): string {
  if (channels === null) {
    return (
      'Slack posts go to a channel, and the channels could not be loaded right now. ' +
      (fallback ? `Without \`slack_channel\` the post goes to #${fallback.name || fallback.id}.` : 'Pass `slack_channel` (a channel id or #name).')
    );
  }
  if (!channels.length) {
    return 'The person who connected this Slack account is not a member of any channel, so nothing can publish here until they join one in Slack.';
  }
  if (fallback) {
    return `Without \`slack_channel\` the post goes to #${fallback.name || fallback.id}, this account's last channel. Pass \`slack_channel\` (an id or #name from \`slackChannels\`) for another.`;
  }
  return 'This Slack account has no default channel yet: ask the user which channel, then pass it as `slack_channel` (an id or #name from `slackChannels`). A post without one cannot publish.';
}
