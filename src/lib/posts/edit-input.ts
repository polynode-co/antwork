/**
 * The checks an edit's arguments pass before `updatePost` writes them, shared
 * by the agent's `update-post` route (MCP `update_post`) and
 * `PATCH /api/v1/posts/{id}`, so an edit is refused for the same reasons
 * whichever way it came in. The edit's twin of `prepareDraft`
 * (`draft-entries.ts`).
 *
 * In the agent's order: the new account (the post's platform follows it),
 * hashtags folded into the text, the Pinterest board, the settings, then a
 * `newBoardName`. The board is created by `createEditBoard`, a separate step,
 * so a caller can run every check (and its idempotency gate) before the one
 * change made on Pinterest.
 *
 * `caller: 'mcp'` answers in the tool's sentences, which the model reads
 * verbatim; `caller: 'api'` answers with codes (`account_unresolved`,
 * `invalid_option`, `tiktok_settings_need_the_creator`,
 * `unknown_pinterest_board`) and takes the board inside `options` as
 * `boardId`, as `POST /api/v1/posts` does.
 */

import { SUPPORTED_PLATFORMS } from './create-posts';
import { foldHashtagsForPlatform } from './fold-hashtags';
import { TOPIC_TAG_KEY } from '@/lib/platforms/threads/topic-tag';
import {
  createBoardForAccount,
  normalizePlatformOptions,
  validateBoardChoice,
  type DraftAccount,
  type DraftContext,
  type DraftRefusal,
  type OptionsCaller,
} from './draft-input';
import type { ContentChange, MetadataChange } from './update-post';
import type { Platform } from '@/lib/platforms/common/text-validations';
import type { SocialAccount } from '@/types/database';
import { resolveSlackChannelChoice } from './slack-channel-input';
import type { SlackChannelRef } from '@/lib/platforms/slack/channels';

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export interface EditSpec {
  text?: string;
  hashtags?: string[];
  /** Rebind the post to this account. */
  accountId?: string;
  /** MCP's `pinterest_board_id`. The API names the board as `options.boardId`. */
  pinterestBoardId?: string;
  /** MCP's `slack_channel` (an id or #name). The API names it as `options.channel`. */
  slackChannel?: string;
  /** The platform settings to set; a key given `null` is removed. `newBoardName` rides here. */
  options?: unknown;
}

/**
 * Which check refused, so each caller can answer in its own shape: the agent
 * adds `postId` (and `settingsUrl`) to some of them, as it always has.
 */
export type EditRefusalKind = 'account' | 'board_platform' | 'board' | 'settings' | 'two_boards' | 'board_create' | 'slack_channel';

export interface PreparedEdit {
  ok: true;
  /** For `updatePost`. */
  content?: ContentChange;
  platformMetadata?: MetadataChange;
  account?: { id: string; platform: string };
  /** The account the post is bound to after this edit, when it moved. */
  newAccount?: DraftAccount;
  /** What was written, after the fold. */
  text?: string;
  hashtags?: string[];
  boardId?: string;
  /** Slack: the channel the post now names. */
  slackChannel?: SlackChannelRef;
  /** A board to create first (`createEditBoard`). */
  newBoardName?: string;
  /** Threads: what became of the hashtags (`threadsTopicFromHashtags`). */
  note?: string;
  /** The account the post is bound to after this edit, and the account's id. */
  targetAccountId: string;
  targetPlatform: string;
}

export type EditOutcome = PreparedEdit | { ok: false; kind: EditRefusalKind; refusal: DraftRefusal };

const refuse = (kind: EditRefusalKind, refusal: DraftRefusal) => ({ ok: false as const, kind, refusal });

/**
 * Every check on an edit's arguments, nothing written. `loadAccount` reads one
 * `social_accounts` doc (the caller's cache, or Firestore).
 */
export async function prepareEdit(
  ctx: DraftContext,
  post: Json,
  spec: EditSpec,
  caller: OptionsCaller,
  loadAccount: (id: string) => Promise<DraftAccount | undefined>,
): Promise<EditOutcome> {
  const api = caller === 'api';

  // Rebind to another account: the post's platform follows it.
  const newAccountId = spec.accountId;
  let newAccount: DraftAccount | undefined;
  let newPlatform: string | undefined;
  if (newAccountId !== undefined) {
    newAccount = await loadAccount(newAccountId);
    if (!newAccount || newAccount.workspaceId !== ctx.workspaceId || !newAccount.isActive) {
      return refuse('account', api
        ? { error: 'account_unresolved', message: 'This account is not connected to the post\'s workspace.' }
        : { error: `Social account '${newAccountId}' not found in this workspace, or it has been disconnected.` });
    }
    newPlatform = typeof newAccount.platform === 'string' && newAccount.platform ? newAccount.platform : undefined;
    if (!newPlatform || !SUPPORTED_PLATFORMS.includes(newPlatform as Platform)) {
      return refuse('account', api
        ? { error: 'account_unresolved', message: `This account is on an unknown platform: '${newPlatform ?? ''}'.` }
        : { error: `Account is bound to an unknown platform: ${newPlatform ? `'${newPlatform}'` : 'None'}` });
    }
  }
  const targetAccountId = newAccountId || (post.accountId as string | undefined) || '';
  const targetPlatform = newPlatform || (post.platform as string | undefined) || '';
  const content = isObject(post.content) ? post.content : {};

  // Hashtags fold into the text (the new text, else the stored one); a tag
  // the text already carries is not added again. YouTube keeps them as tags.
  let text = spec.text;
  let tags = spec.hashtags;
  // Threads: a single hashtag becomes the topic (unless the edit sets one), never text.
  let hashtagTopic: string | undefined;
  let hashtagNote: string | undefined;
  if (tags !== undefined) {
    const base = text ?? (typeof content.text === 'string' ? content.text : '');
    const folded = foldHashtagsForPlatform(targetPlatform, base, tags);
    if (text !== undefined || folded.text !== base) text = folded.text;
    tags = folded.hashtags ?? undefined;
    hashtagTopic = folded.topicTag;
    hashtagNote = folded.note;
  }

  // The board belongs to the account the post is bound to after this call.
  let targetAccount: DraftAccount | undefined = newAccount;
  const target = async () => (targetAccount ??= targetAccountId ? await loadAccount(targetAccountId) : undefined);
  const checkBoard = async (boardId: string) => {
    const problem = await validateBoardChoice(ctx, (await target()) ?? { id: targetAccountId }, boardId);
    if (!problem) return null;
    return refuse('board', api ? { ...problem, message: `'${boardId}' is not a board on this Pinterest account.` } : problem);
  };

  let boardId: string | undefined;
  let patch: Record<string, Record<string, unknown>> | undefined;
  // MCP: the board is its own argument, checked before the settings.
  if (!api && typeof spec.pinterestBoardId === 'string') {
    boardId = spec.pinterestBoardId.trim() || undefined;
    if (boardId) {
      if (targetPlatform !== 'pinterest') {
        return refuse('board_platform', { error: 'pinterest_board_id only applies to a Pinterest post.' });
      }
      const refused = await checkBoard(boardId);
      if (refused) return refused;
      patch = { [targetAccountId]: { boardId } };
    }
  }

  const settings = normalizePlatformOptions(targetPlatform, spec.options, { allowActions: true, caller });
  if ('error' in settings) return refuse('settings', settings);
  // The API: the board travels in `options`, checked once the settings parsed.
  if (api && settings.boardId) {
    boardId = settings.boardId;
    const refused = await checkBoard(boardId);
    if (refused) return refused;
    patch = { [targetAccountId]: { boardId } };
  }

  // A Pinterest `newBoardName`: the composer's "Create board", made by
  // `createEditBoard` once everything here passed, so a refused edit leaves no
  // board behind.
  if (settings.newBoardName && boardId) {
    return refuse('two_boards', api
      ? { error: 'invalid_option', message: 'boardId and newBoardName both name a board. Pass one of them.' }
      : { error: 'pinterest_board_id and platform_options.newBoardName both name a board. Pass one of them.' });
  }
  if (Object.keys(settings.patch).length) {
    patch ??= { [targetAccountId]: {} };
    Object.assign(patch[targetAccountId], settings.patch);
  }
  if (hashtagTopic && !(TOPIC_TAG_KEY in settings.patch)) {
    patch ??= { [targetAccountId]: {} };
    patch[targetAccountId][TOPIC_TAG_KEY] = hashtagTopic;
  }

  // The Slack channel, a destination like the board: MCP's own argument, the
  // API's `options.channel`, checked against the person's channels.
  const requestedChannel = api ? settings.channel : spec.slackChannel?.trim() || undefined;
  let slackChannel: SlackChannelRef | undefined;
  if (requestedChannel) {
    if (targetPlatform !== 'slack') {
      return refuse('slack_channel', api
        ? { error: 'invalid_option', message: 'channel only applies to a Slack post.' }
        : { error: 'slack_channel only applies to a Slack post.' });
    }
    const account = await target();
    const resolved = await resolveSlackChannelChoice(
      (account ?? { id: targetAccountId }) as unknown as SocialAccount,
      requestedChannel,
      caller,
    );
    if ('error' in resolved) return refuse('slack_channel', resolved);
    slackChannel = resolved.channel;
    patch ??= { [targetAccountId]: {} };
    patch[targetAccountId] = { ...(patch[targetAccountId] ?? {}), channelId: slackChannel.id, channelName: slackChannel.name || null };
  }

  return {
    ok: true,
    ...(text !== undefined || tags !== undefined
      ? { content: { set: { ...(text !== undefined ? { text } : {}), ...(tags !== undefined ? { hashtags: tags } : {}) } } }
      : {}),
    ...(patch ? { platformMetadata: { merge: patch } } : {}),
    ...(newAccountId !== undefined && newPlatform ? { account: { id: newAccountId, platform: newPlatform }, newAccount } : {}),
    ...(text !== undefined ? { text } : {}),
    ...(tags !== undefined ? { hashtags: tags } : {}),
    ...(boardId ? { boardId } : {}),
    ...(slackChannel ? { slackChannel } : {}),
    ...(settings.newBoardName ? { newBoardName: settings.newBoardName } : {}),
    ...(hashtagNote ? { note: hashtagNote } : {}),
    targetAccountId,
    targetPlatform,
  };
}

/**
 * Create the edit's `newBoardName` board on Pinterest and point the edit at
 * it. The only change `prepareEdit`'s arguments make outside Antwork, so it
 * runs after every check.
 */
export async function createEditBoard(
  ctx: DraftContext,
  edit: PreparedEdit,
  loadAccount: (id: string) => Promise<DraftAccount | undefined>,
): Promise<
  | { ok: true; edit: PreparedEdit; board?: { id: string; name: string } }
  | { ok: false; kind: 'board_create'; refusal: DraftRefusal }
> {
  if (!edit.newBoardName) return { ok: true, edit };
  const account = edit.newAccount ?? (edit.targetAccountId ? await loadAccount(edit.targetAccountId) : undefined);
  const created = await createBoardForAccount(ctx, account, edit.newBoardName);
  if ('error' in created) return { ok: false, kind: 'board_create', refusal: created };
  const merge = edit.platformMetadata && 'merge' in edit.platformMetadata ? edit.platformMetadata.merge : {};
  const own = { ...(merge[edit.targetAccountId] ?? {}), boardId: created.board.id };
  return {
    ok: true,
    board: created.board,
    edit: {
      ...edit,
      boardId: created.board.id,
      platformMetadata: { merge: { ...merge, [edit.targetAccountId]: own } },
    },
  };
}
