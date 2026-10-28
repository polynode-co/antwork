import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, kindForStatus, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { isYouTubeTokenExpired, refreshYouTubeToken } from './token';

/**
 * A video's comments: `commentThreads.list`, which `youtube.readonly` (asked
 * at connect) covers. Read only: a reply is `comments.insert`, which needs
 * `youtube.force-ssl`, a sensitive scope Antwork does not ask for yet (the
 * registry says so, and the panel offers no reply box).
 *
 * A thread carries at most a few of its replies (`replies.comments`); that is
 * what is shown. A video with comments turned off answers 403
 * `commentsDisabled`, which is an empty list, not a failure.
 */

const API = 'https://www.googleapis.com/youtube/v3/commentThreads';

interface CommentSnippet {
  authorDisplayName?: string;
  authorProfileImageUrl?: string;
  authorChannelUrl?: string;
  textOriginal?: string;
  textDisplay?: string;
  publishedAt?: string;
  likeCount?: number;
  parentId?: string;
}

interface ThreadsResponse {
  nextPageToken?: string;
  items?: Array<{
    id: string;
    snippet?: { videoId?: string; topLevelComment?: { id: string; snippet?: CommentSnippet } };
    replies?: { comments?: Array<{ id: string; snippet?: CommentSnippet }> };
  }>;
}

function toComment(id: string, s: CommentSnippet | undefined, parentId: string | null, videoId: string): Comment {
  const handle = s?.authorChannelUrl?.match(/youtube\.com\/(@[^/?#]+)/)?.[1] ?? null;
  return {
    id,
    parentId,
    author: { name: s?.authorDisplayName ?? '', handle, avatarUrl: s?.authorProfileImageUrl ?? null },
    text: s?.textOriginal ?? s?.textDisplay ?? '',
    createdAt: s?.publishedAt ?? null,
    likeCount: s?.likeCount ?? 0,
    canReply: false,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&lc=${encodeURIComponent(id)}`,
  };
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number },
): Promise<CommentPage> {
  if (isYouTubeTokenExpired(account) && account.refreshToken) {
    try {
      await refreshYouTubeToken(account);
    } catch (error) {
      // error-reporting: log-only — the 401 below retries the refresh and a dead token is a reconnect
      console.warn('YouTube token refresh failed before reading comments:', error);
    }
  }

  const url = new URL(API);
  url.searchParams.set('part', 'snippet,replies');
  url.searchParams.set('videoId', platformPostId);
  url.searchParams.set('maxResults', String(Math.min(100, Math.max(1, opts.limit))));
  url.searchParams.set('order', 'time');
  url.searchParams.set('textFormat', 'plainText');
  if (opts.cursor) url.searchParams.set('pageToken', opts.cursor);

  const send = (token: string | undefined) =>
    fetch(url, { headers: { Authorization: `Bearer ${token ?? ''}` }, signal: AbortSignal.timeout(20_000) });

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
  if (!res.ok) {
    const detail = await res.text();
    if (res.status === 403 && detail.includes('commentsDisabled')) return { comments: [], nextCursor: null };
    throw new CommentsPlatformError('youtube', kindForStatus(res.status), res.status, detail.slice(0, 300));
  }

  const data = (await res.json()) as ThreadsResponse;
  const comments = (data.items ?? []).flatMap((item) => {
    const top = item.snippet?.topLevelComment;
    if (!top) return [];
    const replies = (item.replies?.comments ?? [])
      .map((r) => toComment(r.id, r.snippet, top.id, platformPostId))
      .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
    return [{ ...toComment(top.id, top.snippet, null, platformPostId), replies }];
  });
  return { comments, nextCursor: data.nextPageToken ?? null };
}

export const youtubeComments: CommentsAdapter = { listComments };
