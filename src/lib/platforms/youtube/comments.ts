import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, kindForStatus, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { YOUTUBE_REPLY_SCOPES } from '@/lib/socials/youtube-scopes';
import { isInsufficientScope } from './analytics';
import { isYouTubeTokenExpired, refreshYouTubeToken } from './token';

/**
 * A video's comments.
 *
 *   list       GET  commentThreads?part=snippet,replies&videoId   (youtube.force-ssl)
 *   reply      POST comments?part=snippet  {snippet: {parentId, textOriginal}}
 *   top-level  POST commentThreads?part=snippet
 *                   {snippet: {videoId, topLevelComment: {snippet: {textOriginal}}}}
 *
 * All three need `youtube.force-ssl` (with an OAuth token, commentThreads.list
 * accepts no other scope, #2770), a SENSITIVE scope. It is asked only where
 * `youtube-scopes.ts` says so (`YOUTUBE_REPLIES_LIVE`); the
 * registry tells everyone else `youtube_comments_scope`, reads included. A token without it
 * answers 403 `insufficientPermissions`, which becomes
 * `reconnect_for_comments` with the scope.
 *
 * A thread carries at most a few of its replies (`replies.comments`); that is
 * what is shown. YouTube threads one level: `parentId` must be a top-level
 * comment, so replies carry `canReply: false`. A video with comments turned
 * off answers 403 `commentsDisabled`, which is an empty list, not a failure.
 */

const API = 'https://www.googleapis.com/youtube/v3';

interface CommentSnippet {
  authorDisplayName?: string;
  authorProfileImageUrl?: string;
  authorChannelUrl?: string;
  authorChannelId?: { value?: string };
  textOriginal?: string;
  textDisplay?: string;
  publishedAt?: string;
  likeCount?: number;
  parentId?: string;
}

interface YtComment {
  id: string;
  snippet?: CommentSnippet;
}

interface ThreadsResponse {
  nextPageToken?: string;
  items?: Array<{
    id: string;
    snippet?: { videoId?: string; topLevelComment?: YtComment };
    replies?: { comments?: YtComment[] };
  }>;
}

function toComment(id: string, s: CommentSnippet | undefined, parentId: string | null, videoId: string, ownChannelId: string): Comment {
  const handle = s?.authorChannelUrl?.match(/youtube\.com\/(@[^/?#]+)/)?.[1] ?? null;
  return {
    id,
    parentId,
    author: { name: s?.authorDisplayName ?? '', handle, avatarUrl: s?.authorProfileImageUrl ?? null },
    text: s?.textOriginal ?? s?.textDisplay ?? '',
    createdAt: s?.publishedAt ?? null,
    likeCount: s?.likeCount ?? 0,
    // Only a top-level comment can be a `parentId`.
    canReply: parentId === null,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&lc=${encodeURIComponent(id)}`,
    isOwn: Boolean(ownChannelId && s?.authorChannelId?.value === ownChannelId),
  };
}

/**
 * One Data API call with the channel's token; a 401 refreshes once. A 403 for
 * want of a scope is `permission` with `youtube.force-ssl`; `commentsDisabled`
 * comes back as null for the caller to read.
 */
async function ytCall<T>(account: SocialAccount, url: URL, init: RequestInit = {}): Promise<T | null> {
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — the 401 below retries the refresh and a dead token is a reconnect
      console.warn('YouTube token refresh failed before a comments call:', error);
    }
  }
  const send = (token: string | undefined) =>
    fetch(url, {
      ...init,
      headers: { ...(init.headers as Record<string, string>), Authorization: `Bearer ${token ?? ''}` },
      signal: AbortSignal.timeout(20_000),
    });

  let res = await send(account.accessToken);
  if (res.status === 401 && account.refreshToken) {
    let fresh: string;
    try {
      fresh = await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — a refresh Google refuses is a reconnect, answered as one
      throw new CommentsPlatformError('youtube', 'auth', 401, error instanceof Error ? error.message : 'token refresh failed');
    }
    res = await send(fresh);
  }
  if (res.ok) return (await res.json()) as T;
  const detail = await res
    .text()
    // error-reporting: log-only — an unreadable error body still answers with the status below.
    .catch(() => '');
  if (res.status === 403 && detail.includes('commentsDisabled')) return null;
  if (res.status === 403) {
    let body: unknown = null;
    try {
      body = JSON.parse(detail);
    } catch {
      // error-reporting: log-only — a body that is not JSON is read by its status below
    }
    if (isInsufficientScope(body)) {
      throw new CommentsPlatformError('youtube', 'permission', 403, detail.slice(0, 300), YOUTUBE_REPLY_SCOPES);
    }
  }
  throw new CommentsPlatformError('youtube', kindForStatus(res.status), res.status, detail.slice(0, 300));
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  const url = new URL(`${API}/commentThreads`);
  url.searchParams.set('part', 'snippet,replies');
  url.searchParams.set('videoId', platformPostId);
  url.searchParams.set('maxResults', String(Math.min(100, Math.max(1, opts.limit))));
  url.searchParams.set('order', 'time');
  url.searchParams.set('textFormat', 'plainText');
  if (opts.cursor) url.searchParams.set('pageToken', opts.cursor);

  const data = await ytCall<ThreadsResponse>(account, url);
  if (!data) return { comments: [], nextCursor: null };
  const own = account.accountId;
  const comments = (data.items ?? []).flatMap((item) => {
    const top = item.snippet?.topLevelComment;
    if (!top) return [];
    const replies = (item.replies?.comments ?? [])
      .map((r) => toComment(r.id, r.snippet, top.id, platformPostId, own))
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
    return [{ ...toComment(top.id, top.snippet, null, platformPostId, own), replies }];
  });
  return { comments, nextCursor: data.nextPageToken ?? null };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const post = (path: string, body: unknown) => {
    const url = new URL(`${API}/${path}`);
    url.searchParams.set('part', 'snippet');
    return ytCall<YtComment & { snippet?: CommentSnippet & { topLevelComment?: YtComment } }>(account, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  // `commentsDisabled` on a write is YouTube refusing it, not an empty answer.
  const disabled = () => new CommentsPlatformError('youtube', 'rejected', 403, 'commentsDisabled');
  let created: YtComment | undefined;
  if (commentId) {
    const res = await post('comments', { snippet: { parentId: commentId, textOriginal: text } });
    if (!res) throw disabled();
    created = res;
  } else {
    const res = await post('commentThreads', {
      snippet: { videoId: platformPostId, topLevelComment: { snippet: { textOriginal: text } } },
    });
    if (!res) throw disabled();
    created = res.snippet?.topLevelComment;
  }
  if (!created?.id) throw new CommentsPlatformError('youtube', 'unavailable', 502, 'reply created without an id');

  return {
    ...toComment(
      created.id,
      {
        ...created.snippet,
        textOriginal: created.snippet?.textOriginal ?? text,
        authorDisplayName: created.snippet?.authorDisplayName ?? account.accountName,
        authorProfileImageUrl: created.snippet?.authorProfileImageUrl ?? account.profileImageUrl,
        publishedAt: created.snippet?.publishedAt ?? new Date().toISOString(),
      },
      commentId,
      platformPostId,
      account.accountId,
    ),
    isOwn: true,
  };
}

export const youtubeComments: CommentsAdapter = { listComments, replyToComment };
