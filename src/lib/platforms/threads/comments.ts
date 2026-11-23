import type { SocialAccount } from '@/types/database';
import { CommentsPlatformError, type Comment, type CommentPage, type CommentsAdapter } from '@/lib/comments/types';
import { nestOneLevel } from '@/lib/comments/tree';
import { isoOf, metaGraphCall } from '@/lib/platforms/common/meta-comments';
import { isThreadsContainerNotReady } from '@/lib/platforms/common/error-parser';
import { THREADS_COMMENTS_READ_SCOPES, THREADS_COMMENTS_REPLY_SCOPES } from '@/lib/socials/meta-comments-scopes';
import { waitForThreadsContainer } from './publisher';
import { isThreadsTokenExpired, refreshThreadsToken } from './token';

/**
 * Replies to a Threads post:
 *
 *   list   GET  /{media-id}/conversation   every reply at any depth, flat,
 *               each naming `replied_to`; nested one level by `tree.ts`
 *   reply  POST /me/threads (media_type=TEXT, text, reply_to_id), then
 *          POST /me/threads_publish (creation_id): the publisher's two steps,
 *          with its container wait and its one retry for code 24 / 4279009
 *
 * `threads_read_replies` reads (asked of everyone), `threads_manage_replies`
 * answers (asked only of the accounts `scope-review.ts` lists; the registry refuses a reply for everyone else;
 * `meta-comments-scopes.ts`). Without the scope Threads answers #10, which
 * becomes `reconnect_for_comments` naming it.
 */

const API = 'https://graph.threads.net/v1.0';
/** A text container is usually ready at once; the publisher waits 10s for one. */
const TEXT_CONTAINER_WAIT_MS = 10_000;
const NOT_READY_RETRY_MS = 5_000;

interface ThreadsReply {
  id: string;
  text?: string;
  username?: string;
  timestamp?: string;
  permalink?: string;
  replied_to?: { id?: string };
  is_reply?: boolean;
  /** Asked only when moderating: `HIDDEN` once the account hid it. */
  hide_status?: string;
}

interface ThreadsPage {
  data?: ThreadsReply[];
  paging?: { cursors?: { after?: string }; next?: string };
}

async function tokenFor(account: SocialAccount): Promise<string> {
  if (!account.accessToken) throw new CommentsPlatformError('threads', 'auth', 401, 'no access token');
  if (!isThreadsTokenExpired(account)) return account.accessToken;
  try {
    return await refreshThreadsToken(account);
  } catch (error) {
    // error-reporting: log-only — a token near expiry still works; a dead one answers 190 below and reads as a reconnect
    console.warn('Threads token refresh failed before a comments call:', error);
    return account.accessToken;
  }
}

function ownUsername(account: SocialAccount): string {
  return (account.accountHandle || account.accountName || '').replace(/^@/, '').toLowerCase();
}

function toComment(r: ThreadsReply, rootId: string, own: string): Comment {
  const username = r.username ?? '';
  return {
    id: r.id,
    parentId: r.replied_to?.id ?? rootId,
    author: { name: username, handle: username ? `@${username}` : null, avatarUrl: null },
    text: r.text ?? '',
    createdAt: isoOf(r.timestamp),
    canReply: true,
    url: r.permalink ?? null,
    isOwn: Boolean(username && username.toLowerCase() === own),
  };
}

/**
 * Hidden state, when moderating: Threads hides a top-level reply with
 * everything under it, and a nested one cannot be hidden on its own.
 */
function withModeration(c: Comment, r: ThreadsReply, rootId: string): Comment {
  return { ...c, hidden: r.hide_status === 'HIDDEN', canHide: c.parentId === rootId && !c.isOwn };
}

async function listComments(
  account: SocialAccount,
  platformPostId: string,
  opts: { cursor?: string | null; limit: number; moderation?: boolean },
): Promise<CommentPage> {
  const params = new URLSearchParams({
    fields: `id,text,username,timestamp,permalink,replied_to,is_reply${opts.moderation ? ',hide_status' : ''}`,
    limit: String(Math.min(50, Math.max(1, Math.floor(opts.limit)))),
    access_token: await tokenFor(account),
  });
  if (opts.cursor) params.set('after', opts.cursor);
  const page = await metaGraphCall<ThreadsPage>(
    'threads',
    `${API}/${encodeURIComponent(platformPostId)}/conversation?${params}`,
    THREADS_COMMENTS_READ_SCOPES,
  );
  const own = ownUsername(account);
  const flat = (page.data ?? [])
    .filter((r) => r.id !== platformPostId)
    .map((r) => {
      const c = toComment(r, platformPostId, own);
      return opts.moderation ? withModeration(c, r, platformPostId) : c;
    });
  return {
    comments: nestOneLevel(flat, platformPostId),
    nextCursor: page.paging?.next ? page.paging.cursors?.after ?? null : null,
  };
}

async function replyToComment(
  account: SocialAccount,
  platformPostId: string,
  commentId: string | null,
  text: string,
): Promise<Comment> {
  const token = await tokenFor(account);
  const replyTo = commentId ?? platformPostId;
  const container = await metaGraphCall<{ id?: string }>('threads', `${API}/me/threads`, THREADS_COMMENTS_REPLY_SCOPES, {
    method: 'POST',
    body: new URLSearchParams({ media_type: 'TEXT', text, reply_to_id: replyTo, access_token: token }),
  });
  if (!container.id) throw new CommentsPlatformError('threads', 'unavailable', 502, 'reply container created without an id');

  await waitForThreadsContainer(container.id, token, TEXT_CONTAINER_WAIT_MS);
  const publish = () =>
    metaGraphCall<{ id?: string }>('threads', `${API}/me/threads_publish`, THREADS_COMMENTS_REPLY_SCOPES, {
      method: 'POST',
      body: new URLSearchParams({ creation_id: container.id!, access_token: token }),
    });
  let published: { id?: string };
  try {
    published = await publish();
  } catch (error) {
    // error-reporting: log-only — the one retry the publisher also makes; a second failure propagates to the service
    const notReady = error instanceof Error && isThreadsContainerNotReady(error.message);
    if (!notReady) throw error;
    await new Promise((resolve) => setTimeout(resolve, NOT_READY_RETRY_MS));
    published = await publish();
  }
  if (!published.id) throw new CommentsPlatformError('threads', 'unavailable', 502, 'reply published without an id');

  const username = ownUsername(account);
  return {
    ...toComment({ id: published.id, text, username: username || undefined, timestamp: new Date().toISOString(), replied_to: { id: replyTo } }, platformPostId, username),
    author: { name: account.accountName || username, handle: username ? `@${username}` : null, avatarUrl: account.profileImageUrl ?? null },
  };
}

/** Hide or unhide a top-level reply on the account's post (`threads_manage_replies`). */
async function setCommentHidden(account: SocialAccount, commentId: string, hidden: boolean): Promise<void> {
  const token = await tokenFor(account);
  const res = await metaGraphCall<{ success?: boolean }>(
    'threads',
    `${API}/${encodeURIComponent(commentId)}/manage_reply`,
    THREADS_COMMENTS_REPLY_SCOPES,
    { method: 'POST', body: new URLSearchParams({ hide: String(hidden), access_token: token }) },
  );
  if (res.success === false) throw new CommentsPlatformError('threads', 'rejected', 400, 'manage_reply answered success: false');
}

export const threadsComments: CommentsAdapter = { listComments, replyToComment, setCommentHidden };
