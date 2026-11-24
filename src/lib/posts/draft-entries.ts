/**
 * A request's posts turned into `createPosts` entries: the one builder behind
 * the agent's internal `drafts` route (MCP `create_post`, its `variants` and
 * `posts`) and the public `POST /api/v1/posts` `posts[]` form.
 *
 * Each post goes through the same checks, in the order the agent's
 * `_draft_one_post` ran them: the account, its platform, hashtags folded into
 * the text, tags resolved, the Pinterest board, the settings, then the
 * account's remembered settings. A post that fails one is refused alone, with
 * the payload the caller relays; the rest are written.
 *
 * `caller` changes wording only. MCP refusals keep the agent's sentences
 * (they reach the model as tool results); API refusals carry a code that
 * `refusal-codes.ts` maps to a documented reason.
 */

import { randomBytes } from 'crypto';
import { pausedAccountRefusal } from '@/lib/socials/paused-account-refusal';
import { didYouMean } from '@/lib/connections/closest-account';
import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { SUPPORTED_PLATFORMS, type CreatePostEntry, type ResolvedTarget } from './create-posts';
import { foldHashtagsForPlatform } from './fold-hashtags';
import { TOPIC_TAG_KEY } from '@/lib/platforms/threads/topic-tag';
import {
  applyPostDefaults,
  asSocialAccount,
  normalizePlatformOptions,
  resolveUserTags,
  validateBoardChoice,
  type DraftAccount,
  type DraftContext,
  type DraftRefusal,
  type OptionsCaller,
} from './draft-input';
import type { Platform } from '@/lib/platforms/common/text-validations';
import type { SocialAccount, UserTag } from '@/types/database';
import { resolveSlackChannelChoice } from './slack-channel-input';
import type { SlackChannelRef } from '@/lib/platforms/slack/channels';
import { checkInstagramTags, type InstagramTagCheck } from '@/lib/platforms/instagram/tag-lookup';

type Json = Record<string, unknown>;

/** One post as a caller describes it, before any check. */
export interface DraftSpec {
  accountId: string;
  text: string;
  hashtags?: string[] | null;
  goal?: string | null;
  userTags?: unknown;
  /** MCP's `pinterest_board_id`. The API sends it as `options.boardId` instead. */
  pinterestBoardId?: string | null;
  /** MCP's `slack_channel` (an id or #name). The API sends it as `options.channel` instead. */
  slackChannel?: string | null;
  platformOptions?: unknown;
  /** This post's own media; absent means the request's shared list. */
  mediaUrls?: string[];
}

/** A post that passed every check, ready to write and describe. */
export interface PreparedDraft {
  /** Position in the request. */
  index: number;
  account: DraftAccount;
  platform: Platform;
  entry: CreatePostEntry & { text: string; hashtags: string[] };
  userTags: UserTag[] | null;
  platformMetadata: Record<string, Json> | null;
  /** Settings filled from the account's last published post. */
  prefilled: Json;
  /** The board the pin goes to, chosen or remembered; null when none. */
  effectiveBoard: string | null;
  /** Slack: the channel this post names; null means the account's default at send time. */
  slackChannel: SlackChannelRef | null;
  /** Instagram: each tagged handle looked up on Instagram (`tag-lookup.ts`). Absent without tags. */
  tagChecks?: InstagramTagCheck[];
  /** What was accepted but not applied, e.g. options on a platform that has none. */
  note?: string;
}

/** The agent mints `camp-<12hex>` (it is the `utm_campaign` of every link); so does every caller of this builder. */
export function mintCampaignId(): string {
  return `camp-${randomBytes(6).toString('hex')}`;
}

/** The `social_accounts` docs a request names, read in one batch. */
export async function loadDraftAccounts(accountIds: string[]): Promise<Map<string, DraftAccount>> {
  const accounts = new Map<string, DraftAccount>();
  // An id Firestore refuses (`__invalid__`, Grok Bot 2026-11-04) is a missing
  // account, not a 500: `getAll` throws INVALID_ARGUMENT for the whole batch.
  const ids = Array.from(new Set(accountIds.filter(isDocumentId)));
  if (!ids.length) return accounts;
  const db = getAdminDb();
  const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
  for (const snap of snaps) if (snap.exists) accounts.set(snap.id, { ...snap.data(), id: snap.id });
  return accounts;
}

/** The prepared posts' accounts as `createPosts` takes them, so it does not read them again. */
export function resolvedTargetsFor(prepared: PreparedDraft[]): Map<string, ResolvedTarget> {
  return new Map(
    prepared.map((d) => [
      d.entry.ref,
      {
        ref: d.entry.ref,
        accountId: d.entry.ref,
        platform: d.platform,
        label: String(d.account.accountName || d.platform),
        active: true,
      },
    ])
  );
}

/**
 * Every check `_draft_one_post` ran before its write, in its order, so a post
 * is refused with the same answer: the account, its platform, hashtags folded,
 * tags resolved, the board, the settings, then the remembered settings.
 */
export async function prepareDraft(
  ctx: DraftContext,
  spec: DraftSpec,
  index: number,
  account: DraftAccount | undefined,
  caller: OptionsCaller
): Promise<PreparedDraft | DraftRefusal> {
  const { accountId } = spec;
  // The API keeps its documented `account_unresolved`; the AI is told why.
  const paused = caller === 'mcp' ? pausedAccountRefusal(account, ctx.workspaceId) : null;
  if (paused) return { ...paused };
  if (!account || account.workspaceId !== ctx.workspaceId || !account.isActive) {
    return caller === 'api'
      ? { error: 'account_unresolved', message: 'This account is not connected to this workspace' }
      : {
          error:
            `Social account '${accountId}' not found in this workspace, ` +
            'or it has been disconnected. Call list_social_accounts to ' +
            'find the right account ID.' +
            (await didYouMean(ctx.workspaceId, accountId)),
        };
  }
  const platform = String(account.platform ?? '') as Platform;
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    return caller === 'api'
      ? { error: 'account_unresolved', message: `This account is on an unknown platform: '${platform}'` }
      : { error: `Account is bound to an unknown platform: '${platform}'` };
  }

  // Into the text, so they publish and count toward the limit (YouTube keeps
  // them as video tags).
  const folded = foldHashtagsForPlatform(platform, spec.text, spec.hashtags);
  const text = folded.text;
  const hashtags = folded.hashtags ?? [];

  const tags = await resolveUserTags({ account, platform, text, userTags: spec.userTags });
  if ('error' in tags) return tags;
  // A hint, never a refusal: Instagram only answers for Business and Creator
  // accounts, and a personal account can still be tagged.
  const tagChecks =
    platform === 'instagram' && tags.userTags?.length
      ? await checkInstagramTags(asSocialAccount(account), tags.userTags)
      : [];

  const settings = normalizePlatformOptions(platform, spec.platformOptions, { caller });
  // The API names the board inside its options; MCP passes it on its own,
  // and its settings are checked after the board, as the agent did.
  const apiBoard = !('error' in settings) && typeof settings.boardId === 'string' ? settings.boardId : null;
  const apiChannel = !('error' in settings) && typeof settings.channel === 'string' ? settings.channel : null;
  if ('error' in settings && caller === 'api') return settings;

  const requestedBoard = typeof spec.pinterestBoardId === 'string' ? spec.pinterestBoardId.trim() || null : null;
  const boardId = requestedBoard ?? apiBoard;
  let metadata: Json | null = null;
  if (boardId) {
    if (platform !== 'pinterest') return { error: 'pinterest_board_id only applies to a Pinterest account.' };
    const problem = await validateBoardChoice(ctx, account, boardId);
    if (problem) {
      return caller === 'api'
        ? { ...problem, message: `'${boardId}' is not a board on this Pinterest account.` }
        : problem;
    }
    metadata = { boardId };
  }

  // The Slack channel, a destination like the board: checked against the
  // channels the account's person is in.
  const requestedChannel = (typeof spec.slackChannel === 'string' ? spec.slackChannel.trim() || null : null) ?? apiChannel;
  let slackChannel: SlackChannelRef | null = null;
  if (requestedChannel) {
    if (platform !== 'slack') {
      return caller === 'api'
        ? { error: 'invalid_option', message: 'channel only applies to a Slack account.' }
        : { error: 'slack_channel only applies to a Slack account.' };
    }
    const resolved = await resolveSlackChannelChoice(asSocialAccount(account) as SocialAccount, requestedChannel, caller);
    if ('error' in resolved) return resolved;
    slackChannel = resolved.channel;
    metadata = { ...(metadata ?? {}), channelId: slackChannel.id, ...(slackChannel.name ? { channelName: slackChannel.name } : {}) };
  }

  if ('error' in settings) return settings;
  const chosen = Object.fromEntries(Object.entries(settings.patch).filter(([, v]) => v !== null && v !== undefined));
  // Threads: a single hashtag is the topic, unless the post names its own.
  if (folded.topicTag && chosen[TOPIC_TAG_KEY] === undefined) chosen[TOPIC_TAG_KEY] = folded.topicTag;
  if (Object.keys(chosen).length) metadata = { ...(metadata ?? {}), ...chosen };
  const note = [settings.note, folded.note].filter(Boolean).join(' ');

  // Filled from the account's last published post where the caller chose
  // nothing (board, YouTube visibility / category / kids), and reported back.
  const prefilled = await applyPostDefaults(ctx, account, metadata);
  if (Object.keys(prefilled).length) metadata = { ...(metadata ?? {}), ...prefilled };

  const platformMetadata = metadata ? { [accountId]: metadata } : null;
  return {
    index,
    account,
    platform,
    entry: {
      ref: accountId,
      text,
      hashtags,
      ...(tags.userTags ? { userTags: tags.userTags } : {}),
      ...(platformMetadata ? { platformMetadata } : {}),
      ...(spec.goal ? { goal: spec.goal } : {}),
      ...(spec.mediaUrls ? { mediaUrls: spec.mediaUrls } : {}),
    },
    userTags: tags.userTags,
    platformMetadata,
    prefilled,
    effectiveBoard: boardId || (typeof prefilled.boardId === 'string' ? prefilled.boardId : null),
    slackChannel,
    ...(tagChecks.length ? { tagChecks } : {}),
    ...(note ? { note } : {}),
  };
}
