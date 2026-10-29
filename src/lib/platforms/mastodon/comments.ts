import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, kindForStatus, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { nestOneLevel } from '@/lib/comments/tree';
import { instanceUrlFor, isTokenRevoked, mastodon, remoteAccountId, tokenFor } from './api';
import { statusHtmlToText } from './text';

/**
 * Replies to a status: `GET /api/v1/statuses/:id/context` and
 * `POST /api/v1/statuses` with `in_reply_to_id`, on the account's own server.
 *
 * `read` and `write:statuses`, both already asked at connect. The context is
 * the home server's view of the thread: a reply from a server it never heard
 * from is not in it, the same caveat as its counters (`metrics.ts`).
 */

interface MastodonStatus {
  id: string;
  in_reply_to_id?: string | null;
  content?: string;
  created_at?: string;
  url?: string | null;
  uri?: string;
  favourites_count?: number;
  account?: {
    id?: string;
    acct?: string;
    username?: string;
    display_name?: string;
    avatar_static?: string;
    avatar?: string;
  };
}

function toComment(status: MastodonStatus, ownId: string): Comment {
  const acct = status.account?.acct || status.account?.username || '';
  const isOwn = Boolean(status.account?.id && status.account.id === ownId);
  return {
    id: status.id,
    parentId: status.in_reply_to_id ?? null,
    author: {
      name: status.account?.display_name || status.account?.username || acct,
      handle: acct ? `@${acct}` : null,
      avatarUrl: status.account?.avatar_static || status.account?.avatar || null,
    },
    text: statusHtmlToText(status.content),
    createdAt: status.created_at ?? null,
    likeCount: status.favourites_count ?? 0,
    canReply: true,
    url: status.url ?? status.uri ?? null,
    // Mastodon notifies only the accounts a status mentions.
    ...(acct && !isOwn ? { mention: `@${acct} ` } : {}),
    isOwn,
  };
}

function asPlatformError(error: unknown): never {
  if (error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number') {
    const status = (error as { status: number }).status;
    const kind = isTokenRevoked(error) ? 'auth' : kindForStatus(status);
    throw new CommentsPlatformError('mastodon', kind, status, (error as Error).message);
  }
  throw error;
}

async function listComments(account: SocialAccount, platformPostId: string): Promise<CommentPage> {
  let context: { descendants?: MastodonStatus[] };
  try {
    context = await mastodon<{ descendants?: MastodonStatus[] }>(
      instanceUrlFor(account),
      `/api/v1/statuses/${encodeURIComponent(platformPostId)}/context`,
      { token: tokenFor(account) },
    );
  } catch (error) {
    // error-reporting: log-only — the server's refusal becomes a comments refusal the service counts
    asPlatformError(error);
  }
  const ownId = remoteAccountId(account);
  const flat = (context.descendants ?? []).map((s) => toComment(s, ownId));
  return { comments: nestOneLevel(flat, platformPostId), nextCursor: null };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  let status: MastodonStatus;
  try {
    status = await mastodon<MastodonStatus>(instanceUrlFor(account), '/api/v1/statuses', {
      method: 'POST',
      token: tokenFor(account),
      json: { status: text, in_reply_to_id: commentId ?? platformPostId },
    });
  } catch (error) {
    // error-reporting: log-only — the server's refusal becomes a comments refusal the service counts
    asPlatformError(error);
  }
  return toComment(status, remoteAccountId(account));
}

export const mastodonComments: CommentsAdapter = { listComments, replyToComment };
