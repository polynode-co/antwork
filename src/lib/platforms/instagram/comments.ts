import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { isoOf, metaGraphCall } from '@/lib/platforms/common/meta-comments';
import { instagramCommentsScopesFor } from '@/lib/socials/meta-comments-scopes';
import { isInstagramTokenExpired, refreshInstagramToken } from './token';
import { instagramGraphHost } from './graph-host';

/**
 * Comments on an Instagram post (Instagram Login, graph.instagram.com):
 *
 *   list       GET  /{media-id}/comments?fields=...,replies{...}
 *   reply      POST /{comment-id}/replies   (message)
 *   top-level  POST /{media-id}/comments    (message)
 *
 * All three need `instagram_business_manage_comments`, asked of everyone
 * (`meta-comments-scopes.ts`); an account connected before the connect asked
 * for it lacks it until it reconnects. A token without it answers #10 / #200, which
 * becomes `reconnect_for_comments` with the scope.
 *
 * Instagram threads one level: a reply cannot be replied to, so replies carry
 * `canReply: false` and the answer goes to the comment that started them.
 *
 * The account's own replies come back twice: under their comment (where
 * `username` can be missing, hence `from`) and again as a top-level comment.
 * A top-level entry that is also some comment's reply is dropped, and lends
 * the reply its username.
 * Accounts on the old Facebook Login, and on Unified Login (its permission is
 * `instagram_manage_comments`), read the same edges from graph.facebook.com.
 * `instagram_manage_comments` is not asked of everyone (#3283), so the
 * registry calls this adapter for a Unified Login account only when its owner
 * is on the `scope-review.ts` list.
 */

const IG_API_VERSION = 'v23.0';

interface IgComment {
  id: string;
  text?: string;
  username?: string;
  from?: { id?: string; username?: string };
  timestamp?: string;
  like_count?: number;
  replies?: { data?: IgComment[] };
}

interface IgPage {
  data?: IgComment[];
  paging?: { cursors?: { after?: string }; next?: string };
}

const FIELDS =
  'id,text,username,from{id,username},timestamp,like_count,replies{id,text,username,from{id,username},timestamp,like_count}';

function hostFor(account: SocialAccount): string {
  return instagramGraphHost(account);
}

async function tokenFor(account: SocialAccount): Promise<string> {
  if (!account.accessToken) throw new CommentsPlatformError('instagram', 'auth', 401, 'no access token');
  if (!isInstagramTokenExpired(account)) return account.accessToken;
  try {
    return await refreshInstagramToken(account);
  } catch (error) {
    // error-reporting: log-only — a token near expiry still works; a dead one answers 190 below and reads as a reconnect
    console.warn('Instagram token refresh failed before a comments call:', error);
    return account.accessToken;
  }
}

function ownUsername(account: SocialAccount): string {
  return (account.accountHandle || account.accountName || '').replace(/^@/, '').toLowerCase();
}

function toComment(c: IgComment, parentId: string | null, own: string): Comment {
  const username = c.username || c.from?.username || '';
  return {
    id: c.id,
    parentId,
    author: { name: username, handle: username ? `@${username}` : null, avatarUrl: null },
    text: c.text ?? '',
    createdAt: isoOf(c.timestamp),
    likeCount: c.like_count ?? 0,
    // Instagram threads one level deep.
    canReply: parentId === null,
    url: null,
    isOwn: Boolean(username && username.toLowerCase() === own),
  };
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  const token = await tokenFor(account);
  const params = new URLSearchParams({
    fields: FIELDS,
    limit: String(Math.min(50, Math.max(1, Math.floor(opts.limit)))),
    access_token: token,
  });
  if (opts.cursor) params.set('after', opts.cursor);
  const page = await metaGraphCall<IgPage>(
    'instagram',
    `${hostFor(account)}/${IG_API_VERSION}/${encodeURIComponent(platformPostId)}/comments?${params}`,
    instagramCommentsScopesFor(account),
  );
  const own = ownUsername(account);
  const oldestFirst = (a: Comment, b: Comment) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  const data = page.data ?? [];
  const replyIds = new Set(data.flatMap((c) => (c.replies?.data ?? []).map((r) => r.id)));
  const usernameOf = new Map(data.map((c) => [c.id, c.username || c.from?.username]));
  const comments = data
    .filter((c) => !replyIds.has(c.id))
    .map((c) => ({
      ...toComment(c, null, own),
      replies: (c.replies?.data ?? [])
        .map((r) => toComment({ ...r, username: r.username || r.from?.username || usernameOf.get(r.id) }, c.id, own))
        .sort(oldestFirst),
    }))
    .sort((a, b) => oldestFirst(b, a));
  return { comments, nextCursor: page.paging?.next ? page.paging.cursors?.after ?? null : null };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const token = await tokenFor(account);
  const edge = commentId ? `${encodeURIComponent(commentId)}/replies` : `${encodeURIComponent(platformPostId)}/comments`;
  const res = await metaGraphCall<{ id?: string }>(
    'instagram',
    `${hostFor(account)}/${IG_API_VERSION}/${edge}`,
    instagramCommentsScopesFor(account),
    { method: 'POST', body: new URLSearchParams({ message: text, access_token: token }) },
  );
  if (!res.id) throw new CommentsPlatformError('instagram', 'unavailable', 502, 'reply created without an id');
  const username = ownUsername(account);
  return {
    ...toComment({ id: res.id, text, username: username || undefined, timestamp: new Date().toISOString() }, commentId, username),
    author: { name: username, handle: username ? `@${username}` : null, avatarUrl: account.profileImageUrl ?? null },
    isOwn: true,
  };
}

export const instagramComments: CommentsAdapter = { listComments, replyToComment };
