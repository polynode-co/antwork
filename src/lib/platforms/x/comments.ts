import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, type Comment, type CommentPage, type CommentsAdapter, type CommentsErrorKind } from '@/lib/comments/types';
import { nestOneLevel } from '@/lib/comments/tree';
import { isXSpendCap } from '@/lib/platforms/common/error-parser';
import { isXTokenExpired, refreshXToken } from './token';

/**
 * Replies to a post: recent search on the post's conversation
 * (`GET /2/tweets/search/recent?query=conversation_id:<id>`), and a reply is
 * `POST /2/tweets` with `reply.in_reply_to_tweet_id`. `tweet.read`,
 * `users.read` and `tweet.write`, all asked at connect.
 *
 * Cost: X bills every post a read returns ($0.005 each, X's published price),
 * so a read asks for at most `MAX_X_REPLIES`, never follows `next_token` on its
 * own, and the first page is cached for `X_COMMENTS_CACHE_TTL_MS` (registry).
 *
 * Recent search only reaches the last 7 days. A post older than that gets
 * what the search finds plus `olderThanSearchWindow`, never an empty list
 * that reads as "no replies". The post's age comes from its id (a snowflake),
 * so knowing it costs no read.
 */

const API = 'https://api.x.com/2';

/** Hard cap on replies per read: each one is billed. */
export const MAX_X_REPLIES = 50;
/** X refuses `max_results` under 10 on recent search. */
const MIN_X_RESULTS = 10;
/** How long recent search looks back. */
export const X_SEARCH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const X_COMMENTS_CACHE_TTL_MS = 10 * 60 * 1000;

/** X's snowflake epoch (2010-11-04): ids carry their creation time. */
const SNOWFLAKE_EPOCH_MS = 1288834974657;

/** When the post with this id was created, or null for an id that is not a snowflake. */
export function xPostCreatedAt(id: string): Date | null {
  if (!/^\d{1,20}$/.test(id)) return null;
  // The top 41 bits are milliseconds since the epoch. A double loses the low
  // bits of a 64-bit id, which is far below a millisecond after the shift.
  const ms = Math.floor(Number(id) / 2 ** 22) + SNOWFLAKE_EPOCH_MS;
  // Ids from before snowflakes (2010) would land before the epoch.
  return ms > SNOWFLAKE_EPOCH_MS ? new Date(ms) : null;
}

interface XTweet {
  id: string;
  text?: string;
  author_id?: string;
  created_at?: string;
  public_metrics?: { like_count?: number };
  referenced_tweets?: Array<{ type: string; id: string }>;
}

interface XUser {
  id: string;
  name?: string;
  username?: string;
  profile_image_url?: string;
}

interface SearchResponse {
  data?: XTweet[];
  includes?: { users?: XUser[] };
  meta?: { result_count?: number; next_token?: string };
}

function kindFor(status: number, body: string): CommentsErrorKind {
  if (status === 402 || isXSpendCap(body)) return 'credits';
  if (status === 401) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  // 403 is X refusing this call (who may reply, duplicate text, an app
  // setting), not the user's token: that answers 401.
  return 'rejected';
}

async function accessTokenFor(account: SocialAccount, forceRefresh = false): Promise<string> {
  if (!forceRefresh && account.accessToken && !isXTokenExpired(account)) return account.accessToken;
  try {
    return await refreshXToken(account);
  } catch (error) {
    // error-reporting: log-only — a refresh X refuses is a reconnect, counted by the comments service
    const message = error instanceof Error ? error.message : String(error);
    const dead = !account.refreshToken || /reconnect/i.test(message);
    throw new CommentsPlatformError('x', dead ? 'auth' : 'unavailable', dead ? 401 : 503, message);
  }
}

/** One X call with the account's token; a 401 refreshes the token and tries once more. */
async function xCall<T>(account: SocialAccount, path: string, init: RequestInit = {}): Promise<T> {
  let token = await accessTokenFor(account);
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${API}${path}`, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.ok) return (await res.json()) as T;
    const body = await res
      .text()
      // error-reporting: log-only — an unreadable error body still answers with the status below.
      .catch(() => '');
    if (res.status === 401 && attempt === 0 && account.refreshToken) {
      token = await accessTokenFor(account, true);
      continue;
    }
    throw new CommentsPlatformError('x', kindFor(res.status, body), res.status, body.slice(0, 300));
  }
}

function toComment(tweet: XTweet, user: XUser | undefined, rootId: string, ownId: string): Comment {
  const parentId = tweet.referenced_tweets?.find((r) => r.type === 'replied_to')?.id ?? rootId;
  const username = user?.username;
  return {
    id: tweet.id,
    parentId,
    author: {
      name: user?.name || username || '',
      handle: username ? `@${username}` : null,
      avatarUrl: user?.profile_image_url ?? null,
    },
    text: tweet.text ?? '',
    createdAt: tweet.created_at ?? null,
    likeCount: tweet.public_metrics?.like_count ?? 0,
    canReply: true,
    url: `https://x.com/${username || 'i/web'}/status/${tweet.id}`,
    isOwn: Boolean(tweet.author_id && tweet.author_id === ownId),
  };
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  const maxResults = Math.min(MAX_X_REPLIES, Math.max(MIN_X_RESULTS, Math.floor(opts.limit)));
  const params = new URLSearchParams({
    query: `conversation_id:${platformPostId}`,
    max_results: String(maxResults),
    expansions: 'author_id',
    'user.fields': 'name,username,profile_image_url',
    'tweet.fields': 'created_at,public_metrics,in_reply_to_user_id,referenced_tweets,author_id',
  });
  if (opts.cursor) params.set('next_token', opts.cursor);

  const res = await xCall<SearchResponse>(account, `/tweets/search/recent?${params}`);
  const users = new Map((res.includes?.users ?? []).map((u) => [u.id, u]));
  const flat = (res.data ?? [])
    // The search can return the post itself: it opens its own conversation.
    .filter((t) => t.id !== platformPostId)
    .map((t) => toComment(t, t.author_id ? users.get(t.author_id) : undefined, platformPostId, account.accountId));

  const createdAt = xPostCreatedAt(platformPostId);
  const olderThanSearchWindow = Boolean(createdAt && Date.now() - createdAt.getTime() > X_SEARCH_WINDOW_MS);
  return {
    comments: nestOneLevel(flat, platformPostId),
    nextCursor: res.meta?.next_token ?? null,
    ...(olderThanSearchWindow ? { olderThanSearchWindow: true } : {}),
  };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const inReplyTo = commentId ?? platformPostId;
  const res = await xCall<{ data?: { id?: string; text?: string } }>(account, '/tweets', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text, reply: { in_reply_to_tweet_id: inReplyTo } }),
  });
  const id = res.data?.id;
  if (!id) throw new CommentsPlatformError('x', 'unavailable', 502, 'reply created without an id');
  const username = (account.accountHandle ?? '').replace(/^@/, '');
  return toComment(
    {
      id,
      text: res.data?.text ?? text,
      author_id: account.accountId,
      created_at: new Date().toISOString(),
      referenced_tweets: [{ type: 'replied_to', id: inReplyTo }],
    },
    { id: account.accountId, name: account.accountName, username: username || undefined, profile_image_url: account.profileImageUrl },
    platformPostId,
    account.accountId,
  );
}

export const xComments: CommentsAdapter = { listComments, replyToComment };
