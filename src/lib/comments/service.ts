import { getAdminDb } from '@/lib/firebase-admin';
import { isDocumentId } from '@/lib/firestore-ids';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { validateTextForPlatform, type Platform } from '@/lib/platforms/common/text-validations';
import type { SocialAccount } from '@/types/database';
import { ownerHasComments } from '@/lib/billing/analytics-access';
import { limitReply } from '@/lib/billing/limit-reply';
import { withWorkspaceOffer } from '@/lib/billing/refusal-offer';
import type { OfferFacts } from '@/lib/billing/offer-facts';
import { commentSupportFor } from './registry';
import { canModerateComments, MODERATION_UNAVAILABLE_MESSAGE } from './moderation';
import { invalidateCachedComments, readCachedComments, writeCachedComments } from './cache';
import {
  isCommentsPlatformError,
  type Comment,
  type CommentAbility,
  type CommentPage,
  type CommentSupport,
  type CommentsUnsupportedReason,
} from './types';

/**
 * Reading and replying to comments on a published post: the one engine the
 * web app, MCP and the REST API all call.
 *
 * Every refusal is a code the caller branches on, with the HTTP status the
 * routes answer it with:
 *
 * - `post_not_found` (404): missing, deleted, or in a workspace the actor is
 *   not a member of (one answer for both, as every post read);
 * - `comments_requires_upgrade` (402): the workspace owner is on Free, which
 *   has no comments (`userMessage` and `upgradeUrl` say where to upgrade);
 * - `not_published` (409): there is nothing on the network to comment on yet;
 * - `comments_unsupported` (409): the network, or this kind of account, does
 *   not share comments with apps (`reason` says which);
 * - `reconnect_for_comments` (409): the network refused the account's token,
 *   the token lacks the comment permission (`scopes` names it), or the
 *   account is marked for reconnection;
 * - `account_inactive` (409): the account the post went out from is gone;
 * - `invalid_text` (400): an empty reply, or one over the network's limit;
 * - `platform_error` (502): the network refused or failed the call.
 *
 * A network's refusal is a product outcome (`comments_platform_refused`),
 * never an `$exception`; only a throw from our own code reaches the route's
 * `serverErrorResponse`.
 */

export type CommentsRefusalCode =
  | 'post_not_found'
  | 'comments_requires_upgrade'
  | 'not_published'
  | 'comments_unsupported'
  | 'reconnect_for_comments'
  | 'account_inactive'
  | 'invalid_text'
  | 'platform_error';

export interface CommentsRefusal {
  ok: false;
  code: CommentsRefusalCode;
  message: string;
  status: number;
  reason?: CommentsUnsupportedReason;
  scopes?: string[];
  /** `comments_requires_upgrade` only: the sentence an AI relays, and the plan page. */
  userMessage?: string;
  upgradeUrl?: string;
  /** `comments_requires_upgrade` only: a paid plan reads comments here but cannot reply yet (Facebook, Threads). */
  readOnly?: true;
  /** `comments_requires_upgrade` only: the yearly offer the owner can take now (`refusal-offer.ts`). */
  offer?: OfferFacts;
  /** `coming_soon` / `meta_reply_permission` / `meta_comments_permission` only: for the AI, not the user (agents re-polled it every few hours). */
  nextStep?: string;
}

export interface CommentsActor {
  actorId: string;
  /** When set, a post in another workspace is not found. */
  workspaceId?: string;
  /** The surface the read or reply came through, for the events. */
  surface?: 'mcp' | 'api';
}

export interface ReplyAbility {
  allowed: boolean;
  /** A reply to the post itself, not only to a comment. */
  topLevel: boolean;
  reason?: CommentsUnsupportedReason;
  message?: string;
}

export interface PostComments {
  ok: true;
  postId: string;
  platform: string;
  accountId: string;
  comments: Comment[];
  nextCursor: string | null;
  reply: ReplyAbility;
  /**
   * Whether comments here can be hidden and unhidden (`moderation.ts`); each
   * comment's `canHide` says which ones.
   */
  moderation: { allowed: boolean };
  /**
   * The network only searches recent replies (X: 7 days) and the post is
   * older: earlier replies are missing from `comments`. `note` says so.
   */
  olderThanSearchWindow?: true;
  note?: string;
  /** Served from the short-lived cache (`cache.ts`), read from the network at this time. */
  cachedAt?: string;
}

export interface CommentReplied {
  ok: true;
  postId: string;
  platform: string;
  comment: Comment;
}

export const DEFAULT_COMMENTS_LIMIT = 20;
export const MAX_COMMENTS_LIMIT = 50;

interface Target {
  ok: true;
  postId: string;
  workspaceId: string;
  platform: string;
  platformPostId: string;
  account: SocialAccount;
  support: CommentSupport;
}

function refuse(code: CommentsRefusalCode, message: string, extra: Partial<CommentsRefusal> = {}): CommentsRefusal {
  const status =
    code === 'post_not_found' ? 404
      : code === 'invalid_text' ? 400
        : code === 'platform_error' ? 502
          : code === 'comments_requires_upgrade' ? 402
            : 409;
  return { ok: false, code, message, status, ...extra };
}

function unsupportedRefusal(ability: Extract<CommentAbility, { ok: false }>): CommentsRefusal {
  if ('reconnect' in ability) {
    return refuse('reconnect_for_comments', ability.message, { scopes: ability.scopes });
  }
  return refuse('comments_unsupported', ability.message, {
    reason: ability.reason,
    ...(ability.scopes ? { scopes: ability.scopes } : {}),
    ...(ability.reason === 'coming_soon' || ability.reason === 'meta_reply_permission' || ability.reason === 'meta_comments_permission'
      ? { nextStep: COMING_SOON_NEXT_STEP }
      : {}),
  });
}

/**
 * Agents re-checked a `coming_soon` network every few hours,
 * as if it could open mid-conversation.
 */
export const COMING_SOON_NEXT_STEP =
  "Don't check again until Antwork announces it; it won't change today.";

/** `platformStatus[platform].postId` once the network accepted the post. */
function platformPostIdOf(post: Record<string, unknown>, platform: string): string | null {
  const status = (post.platformStatus as Record<string, unknown> | undefined)?.[platform];
  if (!status || typeof status !== 'object') return null;
  const s = status as { status?: string; postId?: unknown };
  return s.status === 'success' && typeof s.postId === 'string' && s.postId ? s.postId : null;
}

/** What a refusal is counted with: filled in as soon as the post is read. */
interface RefusalContext {
  platform?: string;
  workspaceId?: string;
}

/**
 * What no plan opens on this post: the network, or this kind of account,
 * never shares comments, or the permission is not available yet (#3325).
 * Checked before the plan, so Free is never offered an upgrade a paid plan
 * would answer with `comments_unsupported`. A missing permission an account
 * could reconnect for is not here: on Free the plan is still the answer.
 */
function networkRefusal(
  action: 'read' | 'reply' | 'hide',
  platform: string,
  account: SocialAccount,
  support: CommentSupport,
): CommentsRefusal | null {
  const ability = action === 'reply' ? support.reply : support.read;
  if (!ability.ok && !('reconnect' in ability)) return unsupportedRefusal(ability);
  if (action === 'hide' && (!support.adapter?.setCommentHidden || !canModerateComments(platform, account))) {
    return refuse('comments_unsupported', MODERATION_UNAVAILABLE_MESSAGE);
  }
  return null;
}

async function loadTarget(
  postId: string,
  actor: CommentsActor,
  action: 'read' | 'reply' | 'hide',
  ctx: RefusalContext,
): Promise<Target | CommentsRefusal> {
  const notFound = refuse('post_not_found', 'Post not found.');
  if (!isDocumentId(postId)) return notFound;
  const db = getAdminDb();
  const snap = await db.collection('posts').doc(postId).get();
  const post = snap.exists ? (snap.data() as Record<string, unknown>) : null;
  const workspaceId = typeof post?.workspaceId === 'string' ? post.workspaceId : '';
  if (!post || post.deletedAt || !workspaceId) return notFound;
  if (actor.workspaceId && actor.workspaceId !== workspaceId) return notFound;
  if (typeof post.platform === 'string') ctx.platform = post.platform;
  // Any member reads. A reply goes out as the account, so it is a send:
  // `send_post` under roles (`lib/workspace-roles.ts`), which owner, admin and
  // editor all hold today; a role without it would read but not reply.
  const allowed = action === 'read'
    ? await isWorkspaceMember(actor.actorId, workspaceId)
    : await canInWorkspace(actor.actorId, workspaceId, 'send_post');
  if (!allowed) return notFound;
  ctx.workspaceId = workspaceId;

  const platform = typeof post.platform === 'string' ? post.platform : '';
  const accountId = typeof post.accountId === 'string' ? post.accountId : '';
  const accountSnap = accountId ? await db.collection('social_accounts').doc(accountId).get() : null;
  const account = accountSnap?.exists ? ({ id: accountSnap.id, ...accountSnap.data() } as SocialAccount) : null;
  const support = platform && account ? commentSupportFor(platform, account) : null;

  // Comments are a paid-plan feature (Free has none, `plans.json`): the
  // workspace owner's plan decides, as for analytics. Only where a paid plan
  // would open them: otherwise the network's own answer, whatever the plan.
  const workspace = await db.collection('workspaces').doc(workspaceId).get();
  if (!(await ownerHasComments(workspace.data()?.ownerId))) {
    const unsupported = support && account ? networkRefusal(action, platform, account, support) : null;
    if (unsupported) return unsupported;
    const reply = limitReply('comments', { workspaceId });
    // Facebook and Threads read but take no replies yet: the upsell says so.
    const readOnly = support !== null && support.read.ok && !support.reply.ok;
    return refuse(
      'comments_requires_upgrade',
      `${reply.instruction} Comments are part of every paid plan; this workspace's owner is on Free.` +
        `${readOnly ? ' On this network a paid plan reads comments but cannot reply to them yet.' : ''} Drafting, scheduling and publishing keep working.`,
      await withWorkspaceOffer({ userMessage: reply.userMessage, upgradeUrl: reply.upgradeUrl, ...(readOnly ? { readOnly: true as const } : {}) }, workspaceId),
    );
  }

  const platformPostId = platform ? platformPostIdOf(post, platform) : null;
  if (!platform || !platformPostId) {
    return refuse('not_published', 'This post is not published yet, so it has no comments to read or answer.');
  }

  if (!account || !support) {
    return refuse('account_inactive', 'The account this post went out from is no longer connected.');
  }
  if (support.read.ok && account.isActive === false) {
    return refuse('reconnect_for_comments', 'This account needs to be reconnected before its comments can be read.');
  }
  return { ok: true, postId, workspaceId, platform, platformPostId, account, support };
}

/** A network's refusal as a refusal code, counted; anything else rethrows. */
function platformRefusal(error: unknown, target: Target, action: 'list' | 'reply' | 'hide', actor: CommentsActor): CommentsRefusal {
  const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
  if (!isCommentsPlatformError(error) && !timedOut) throw error;
  const kind = isCommentsPlatformError(error) ? error.kind : 'unavailable';
  const status = isCommentsPlatformError(error) ? error.status : 504;
  console.warn(`[comments] ${target.platform} ${action} refused (${status}, ${kind}) for post ${target.postId}`);
  void captureServer(
    actor.actorId,
    EVENTS.COMMENTS_PLATFORM_REFUSED,
    { workspace_id: target.workspaceId, platform: target.platform, action, kind, platform_status: status },
    undefined,
    actor.surface ? { surface: actor.surface } : undefined,
  );
  if (kind === 'auth' || kind === 'permission') {
    const scopes = isCommentsPlatformError(error) && error.scopes?.length ? [...error.scopes] : undefined;
    return refuse(
      'reconnect_for_comments',
      'The network refused this account\'s permission to read or reply to comments. Reconnect the account and try again.',
      scopes ? { scopes } : {},
    );
  }
  if (kind === 'not_found') {
    return refuse('platform_error', 'The network no longer has this post or comment.');
  }
  if (kind === 'rate_limited') {
    return refuse('platform_error', 'The network is rate-limiting comment requests. Try again in a few minutes.');
  }
  if (kind === 'credits') {
    // Antwork's own allowance with the network (X's monthly spend cap), not
    // the user's: logged loud for us, worded so nobody reconnects for it.
    console.error(`[comments] ${target.platform} API allowance spent (${status}); raise it in the developer console`);
    return refuse(
      'platform_error',
      "Antwork's API allowance with this network is used up for now, so comments can't be read or answered. Try again later.",
    );
  }
  if (kind === 'rejected') {
    return refuse(
      'platform_error',
      action === 'reply'
        ? 'The network refused this reply. It may limit who can reply to this post, or refuse a repeated text.'
        : action === 'hide'
          ? 'The network refused to hide or unhide this comment. Threads hides only replies to the post itself, not replies under them.'
          : 'The network refused the comments request.',
    );
  }
  return refuse('platform_error', 'The network did not answer the comments request. Try again shortly.');
}

function replyAbility(support: CommentSupport): ReplyAbility {
  if (support.reply.ok) return { allowed: true, topLevel: support.topLevelReply };
  if ('reconnect' in support.reply) return { allowed: false, topLevel: false, message: support.reply.message };
  return { allowed: false, topLevel: false, reason: support.reply.reason, message: support.reply.message };
}

function withCanReply(comments: Comment[], allowed: boolean): Comment[] {
  return comments.map((c) => ({
    ...c,
    canReply: allowed && c.canReply,
    ...(c.replies ? { replies: withCanReply(c.replies, allowed) } : {}),
  }));
}

function countAll(comments: Comment[]): number {
  return comments.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);
}

/**
 * Every refusal is counted as `comments_refused`: a "coming soon", a Free
 * owner, an unsupported network or account, a missing permission. Without it
 * only successful reads and the network's own refusals were counted, so the
 * people who tried and were turned away were invisible. A network's refusal
 * also keeps its `comments_platform_refused` (kind, HTTP status); here it is
 * `code: platform_error`. `post_not_found` and `invalid_text` are not counted:
 * they are a wrong id or an empty reply, not someone the feature turned away.
 */
function countRefusal(
  result: CommentsRefusal,
  action: 'read' | 'reply' | 'hide',
  ctx: RefusalContext,
  actor: CommentsActor,
): void {
  if (result.code === 'post_not_found' || result.code === 'invalid_text') return;
  void captureServer(
    actor.actorId,
    EVENTS.COMMENTS_REFUSED,
    {
      action,
      code: result.code,
      ...(result.reason ? { reason: result.reason } : {}),
      ...(ctx.platform ? { platform: ctx.platform } : {}),
      ...(ctx.workspaceId ? { workspace_id: ctx.workspaceId } : {}),
    },
    undefined,
    actor.surface ? { surface: actor.surface } : undefined,
  );
}

export async function listPostComments(
  postId: string,
  actor: CommentsActor,
  opts: { cursor?: string | null; limit?: number } = {},
): Promise<PostComments | CommentsRefusal> {
  const ctx: RefusalContext = {};
  const result = await readPostComments(postId, actor, opts, ctx);
  if (!result.ok) countRefusal(result, 'read', ctx, actor);
  return result;
}

async function readPostComments(
  postId: string,
  actor: CommentsActor,
  opts: { cursor?: string | null; limit?: number },
  ctx: RefusalContext,
): Promise<PostComments | CommentsRefusal> {
  const target = await loadTarget(postId, actor, 'read', ctx);
  if (!target.ok) return target;
  if (!target.support.read.ok) return unsupportedRefusal(target.support.read);

  const asked = Number.isFinite(opts.limit) ? Math.floor(opts.limit!) : DEFAULT_COMMENTS_LIMIT;
  const limit = Math.min(MAX_COMMENTS_LIMIT, Math.max(1, asked));
  const cursor = opts.cursor ?? null;
  // Only the first page is cached, and only where the network bills reads.
  const ttl = !cursor ? target.support.cacheTtlMs : undefined;
  const cacheKey = { platform: target.platform, accountId: target.account.id, platformPostId: target.platformPostId, limit };
  const cached = ttl ? await readCachedComments(postId, cacheKey) : null;
  const moderation = canModerateComments(target.platform, target.account) && Boolean(target.support.adapter?.setCommentHidden);
  let page: CommentPage;
  if (cached) {
    page = cached.page;
  } else {
    try {
      page = await target.support.adapter!.listComments(target.account, target.platformPostId, { cursor, limit, ...(moderation ? { moderation } : {}) });
    } catch (error) {
      // error-reporting: log-only — a network's refusal is a product event (platformRefusal); our own throws rethrow
      return platformRefusal(error, target, 'list', actor);
    }
    if (ttl) await writeCachedComments(postId, cacheKey, page, ttl);
  }

  const reply = replyAbility(target.support);
  // Networks that answer with the whole thread (Mastodon, Bluesky) are cut to
  // the newest `limit` comments here; the paged ones already were.
  const comments = withCanReply(page.comments.slice(0, limit), reply.allowed);

  void captureServer(
    actor.actorId,
    EVENTS.POST_COMMENTS_VIEWED,
    {
      workspace_id: target.workspaceId,
      platform: target.platform,
      comment_count: countAll(comments),
      paged: Boolean(cursor),
      cached: Boolean(cached),
      older_than_search_window: Boolean(page.olderThanSearchWindow),
    },
    undefined,
    actor.surface ? { surface: actor.surface } : undefined,
  );

  return {
    ok: true,
    postId,
    platform: target.platform,
    accountId: target.account.id,
    comments,
    nextCursor: page.nextCursor,
    reply,
    moderation: { allowed: moderation },
    ...(page.olderThanSearchWindow
      ? {
          olderThanSearchWindow: true as const,
          note: 'This network only searches replies from the last 7 days and this post is older, so earlier replies are not in this list. They are still on the network.',
        }
      : {}),
    ...(cached ? { cachedAt: cached.cachedAt.toISOString() } : {}),
  };
}

export async function replyToPostComment(
  postId: string,
  commentId: string | null,
  text: string,
  actor: CommentsActor,
): Promise<CommentReplied | CommentsRefusal> {
  const ctx: RefusalContext = {};
  const result = await sendCommentReply(postId, commentId, text, actor, ctx);
  if (!result.ok) countRefusal(result, 'reply', ctx, actor);
  return result;
}

async function sendCommentReply(
  postId: string,
  commentId: string | null,
  text: string,
  actor: CommentsActor,
  ctx: RefusalContext,
): Promise<CommentReplied | CommentsRefusal> {
  const body = typeof text === 'string' ? text.trim() : '';
  if (!body) return refuse('invalid_text', 'The reply is empty.');

  const target = await loadTarget(postId, actor, 'reply', ctx);
  if (!target.ok) return target;
  if (!target.support.reply.ok) return unsupportedRefusal(target.support.reply);
  if (!commentId && !target.support.topLevelReply) {
    return refuse('comments_unsupported', 'This network only takes replies to a comment: pass the comment id.');
  }

  const check = validateTextForPlatform(target.platform as Platform, body, target.account.maxCharacters);
  if (!check.valid) return refuse('invalid_text', check.error ?? 'The reply is over the network\'s character limit.');

  let comment: Comment;
  try {
    comment = await target.support.adapter!.replyToComment!(target.account, target.platformPostId, commentId, body);
  } catch (error) {
    // error-reporting: log-only — a network's refusal is a product event (platformRefusal); our own throws rethrow
    return platformRefusal(error, target, 'reply', actor);
  }
  // The cached list no longer has this reply.
  if (target.support.cacheTtlMs) await invalidateCachedComments(postId);

  void captureServer(
    actor.actorId,
    EVENTS.COMMENT_REPLIED,
    { workspace_id: target.workspaceId, platform: target.platform, is_top_level: !commentId, character_count: check.characterCount },
    undefined,
    actor.surface ? { surface: actor.surface } : undefined,
  );

  return { ok: true, postId, platform: target.platform, comment: { ...comment, canReply: true } };
}

export interface CommentHiddenSet {
  ok: true;
  postId: string;
  platform: string;
  commentId: string;
  hidden: boolean;
}

/**
 * Hide (`hidden: true`) or unhide a comment on a published post: Threads
 * replies and Facebook Page comments (`moderation.ts`). Hiding goes out as
 * the account, so it takes `send_post` like a reply. Every other network, and
 * every account the permission is not asked of, answers
 * `comments_unsupported`.
 */
export async function setPostCommentHidden(
  postId: string,
  commentId: string,
  hidden: boolean,
  actor: CommentsActor,
): Promise<CommentHiddenSet | CommentsRefusal> {
  const ctx: RefusalContext = {};
  const result = await sendCommentHidden(postId, commentId, hidden, actor, ctx);
  if (!result.ok) countRefusal(result, 'hide', ctx, actor);
  return result;
}

async function sendCommentHidden(
  postId: string,
  commentId: string,
  hidden: boolean,
  actor: CommentsActor,
  ctx: RefusalContext,
): Promise<CommentHiddenSet | CommentsRefusal> {
  const id = typeof commentId === 'string' ? commentId.trim() : '';
  if (!id) return refuse('invalid_text', 'Pass the id of the comment to hide or unhide.');

  const target = await loadTarget(postId, actor, 'hide', ctx);
  if (!target.ok) return target;
  if (!target.support.read.ok) return unsupportedRefusal(target.support.read);
  const adapter = target.support.adapter;
  if (!adapter?.setCommentHidden || !canModerateComments(target.platform, target.account)) {
    return refuse('comments_unsupported', MODERATION_UNAVAILABLE_MESSAGE);
  }

  try {
    await adapter.setCommentHidden(target.account, id, hidden);
  } catch (error) {
    // error-reporting: log-only — a network's refusal is a product event (platformRefusal); our own throws rethrow
    return platformRefusal(error, target, 'hide', actor);
  }
  if (target.support.cacheTtlMs) await invalidateCachedComments(postId);

  void captureServer(
    actor.actorId,
    EVENTS.COMMENT_HIDDEN_SET,
    { workspace_id: target.workspaceId, platform: target.platform, hidden },
    undefined,
    actor.surface ? { surface: actor.surface } : undefined,
  );

  return { ok: true, postId, platform: target.platform, commentId: id, hidden };
}
