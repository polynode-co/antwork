import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { isoOf, metaGraphCall } from '@/lib/platforms/common/meta-comments';
import { FACEBOOK_COMMENTS_READ_SCOPES, FACEBOOK_COMMENTS_REPLY_SCOPES } from '@/lib/socials/meta-comments-scopes';

/**
 * Comments on a Facebook Page post, with the Page token the account holds:
 *
 *   list       GET  /{post-id}/comments?filter=toplevel&fields=...,comments{...}
 *   reply      POST /{comment-id}/comments   (message)
 *   top-level  POST /{post-id}/comments      (message)
 *
 * Reading what visitors wrote needs `pages_read_user_content` (asked of
 * everyone), answering as the Page `pages_manage_engagement` (not asked of every
 * account; the registry refuses a reply where it is missing). A Page token without the scope answers #10 /
 * #200, which becomes `reconnect_for_comments` naming it.
 *
 * Works on both id shapes the publisher stores: `pageId_postId` for feed
 * posts and a bare id for photos and videos. Facebook threads one level, so a
 * reply carries `canReply: false` and the answer goes to its top comment.
 */

const FB_API_VERSION = 'v21.0';
const API = `https://graph.facebook.com/${FB_API_VERSION}`;

interface FbComment {
  id: string;
  message?: string;
  from?: { id?: string; name?: string };
  created_time?: string;
  like_count?: number;
  permalink_url?: string;
  comments?: { data?: FbComment[] };
}

interface FbPage {
  data?: FbComment[];
  paging?: { cursors?: { after?: string }; next?: string };
}

const FIELDS =
  'id,message,from,created_time,like_count,permalink_url,comments{id,message,from,created_time,like_count,permalink_url}';

function toComment(c: FbComment, parentId: string | null, pageId: string): Comment {
  return {
    id: c.id,
    parentId,
    // `from` is withheld on comments by people who did not allow apps to see
    // them; the panel shows "a Facebook user" then.
    author: { name: c.from?.name ?? '', handle: null, avatarUrl: null },
    text: c.message ?? '',
    createdAt: isoOf(c.created_time),
    likeCount: c.like_count ?? 0,
    canReply: parentId === null,
    url: c.permalink_url ?? null,
    isOwn: Boolean(c.from?.id && c.from.id === pageId),
  };
}

function tokenOf(account: SocialAccount): string {
  if (!account.accessToken) throw new CommentsPlatformError('facebook', 'auth', 401, 'no page token');
  return account.accessToken;
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  const params = new URLSearchParams({
    fields: FIELDS,
    filter: 'toplevel',
    order: 'reverse_chronological',
    limit: String(Math.min(50, Math.max(1, Math.floor(opts.limit)))),
    access_token: tokenOf(account),
  });
  if (opts.cursor) params.set('after', opts.cursor);
  const page = await metaGraphCall<FbPage>(
    'facebook',
    `${API}/${encodeURIComponent(platformPostId)}/comments?${params}`,
    FACEBOOK_COMMENTS_READ_SCOPES,
  );
  const oldestFirst = (a: Comment, b: Comment) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '');
  const comments = (page.data ?? [])
    .map((c) => ({
      ...toComment(c, null, account.accountId),
      replies: (c.comments?.data ?? []).map((r) => toComment(r, c.id, account.accountId)).sort(oldestFirst),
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
  const target = commentId ?? platformPostId;
  const res = await metaGraphCall<{ id?: string }>(
    'facebook',
    `${API}/${encodeURIComponent(target)}/comments`,
    FACEBOOK_COMMENTS_REPLY_SCOPES,
    { method: 'POST', body: new URLSearchParams({ message: text, access_token: tokenOf(account) }) },
  );
  if (!res.id) throw new CommentsPlatformError('facebook', 'unavailable', 502, 'reply created without an id');
  return {
    ...toComment(
      { id: res.id, message: text, from: { id: account.accountId, name: account.accountName }, created_time: new Date().toISOString() },
      commentId,
      account.accountId,
    ),
    author: { name: account.accountName ?? '', handle: null, avatarUrl: account.profileImageUrl ?? null },
  };
}

export const facebookComments: CommentsAdapter = { listComments, replyToComment };
