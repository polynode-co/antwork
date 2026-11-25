import type { SocialAccount } from '@/types/database';

/**
 * Comments on a published post, read live from the network.
 *
 * Nothing here is stored: every list is fetched from the platform when asked,
 * and a reply goes straight to it. One source of truth, the network's.
 */

export interface CommentAuthor {
  /** Display name. Empty when the network does not share it (LinkedIn members). */
  name: string;
  /** `@handle` as the network shows it, or null. */
  handle: string | null;
  avatarUrl: string | null;
}

export interface Comment {
  /** The network's id, as `reply_to_comment` takes it back. */
  id: string;
  /** The comment this one answers, or null for a reply to the post itself. */
  parentId: string | null;
  author: CommentAuthor;
  text: string;
  createdAt: string | null;
  likeCount?: number;
  /** One nesting level: deeper replies are flattened into their top-level comment. */
  replies?: Comment[];
  canReply: boolean;
  /** The comment on the network, when it has its own address. */
  url?: string | null;
  /**
   * Text a reply should start with for the author to be notified (Mastodon
   * only notifies the accounts a status mentions). Absent where the network
   * notifies on its own.
   */
  mention?: string;
  /** Written by the connected account itself. */
  isOwn?: boolean;
  /**
   * Hidden by the account (Threads' `hide_status`, Facebook's `is_hidden`):
   * still on the network, seen only by its author and the account.
   */
  hidden?: boolean;
  /** The account can hide or unhide this one (`moderation.ts`). */
  canHide?: boolean;
}

export interface CommentPage {
  comments: Comment[];
  nextCursor: string | null;
  /**
   * The network only searches recent replies (X: the last 7 days) and this
   * post is older, so replies from before that window are missing. The list
   * is what the search gave, never "no replies".
   */
  olderThanSearchWindow?: boolean;
}

export interface CommentsAdapter {
  listComments(
    account: SocialAccount,
    platformPostId: string,
    /**
     * `moderation`: also read the hidden state (`hidden`, `canHide`), only
     * for an account that may moderate (`moderation.ts`).
     */
    opts: { cursor?: string | null; limit: number; moderation?: boolean },
  ): Promise<CommentPage>;
  /** `commentId` null replies to the post itself. */
  replyToComment?(
    account: SocialAccount,
    platformPostId: string,
    commentId: string | null,
    text: string,
  ): Promise<Comment>;
  /** Hide (`hidden: true`) or unhide a comment on the account's post. */
  setCommentHidden?(account: SocialAccount, commentId: string, hidden: boolean): Promise<void>;
}

/**
 * Why a network has no comments here, as a stable code. The web panel words
 * it per locale; MCP and the API carry the English `message` beside it.
 */
export type CommentsUnsupportedReason =
  | 'coming_soon'
  | 'no_comments_api'
  | 'linkedin_personal'
  | 'discord_webhook'
  | 'telegram_bot'
  | 'youtube_comments_scope'
  /** Facebook / Threads replies: the reply permission is not granted; reading works. */
  | 'meta_reply_permission'
  /**
   * Instagram on Unified Login, reading and replying: the account does not hold
   * `instagram_manage_comments` (#3283); Instagram Login works.
   */
  | 'meta_comments_permission'
  /** An Instagram or Facebook story: stories have no comments (replies arrive as messages), #3387. */
  | 'story';

/** What a network allows, for reading and for replying, separately. */
export type CommentAbility =
  | { ok: true }
  | { ok: false; reason: CommentsUnsupportedReason; message: string; scopes?: string[] }
  /**
   * The network allows it, and the account's recorded grant lacks `scopes`
   * (Instagram stores what was granted at connect): a reconnect asks for them.
   * Answered as `reconnect_for_comments`, never as unsupported.
   */
  | { ok: false; reconnect: true; message: string; scopes: string[] };

export interface CommentSupport {
  read: CommentAbility;
  reply: CommentAbility;
  /** A reply to the post itself, not only to a comment. */
  topLevelReply: boolean;
  adapter: CommentsAdapter | null;
  /**
   * Keep the first page in `comment_cache/{postId}` this long
   * (`src/lib/comments/cache.ts`). For networks that bill each comment read
   * (X); any network can opt in. A reply clears it.
   */
  cacheTtlMs?: number;
}

/**
 * `credits`: Antwork's own API allowance with the network is spent (X's
 * monthly spend cap, 402 credits depleted). The user's token is fine.
 *
 * `permission`: the token works but was granted without the comment
 * permission (Meta's #10 / #200, an account connected before it was asked
 * for, YouTube's insufficient scope). A reconnect asks for the `scopes` on
 * the error.
 */
export type CommentsErrorKind = 'auth' | 'permission' | 'not_found' | 'rejected' | 'rate_limited' | 'credits' | 'unavailable';

/**
 * The network refused a comments call. A product outcome, not a defect:
 * the service turns it into a refusal code and a product event.
 *
 * Recognised by `isCommentsPlatformError`, never `instanceof`: a class
 * thrown in one server chunk and caught in another is not the same class.
 */
export class CommentsPlatformError extends Error {
  readonly isCommentsPlatformError = true;
  constructor(
    public readonly platform: string,
    public readonly kind: CommentsErrorKind,
    public readonly status: number,
    detail: string,
    /** With `permission`: what a reconnect has to grant. */
    public readonly scopes?: readonly string[],
  ) {
    super(`${platform} comments failed (${status}): ${detail}`);
    this.name = 'CommentsPlatformError';
  }
}

export function isCommentsPlatformError(error: unknown): error is CommentsPlatformError {
  return Boolean(error && typeof error === 'object' && (error as { isCommentsPlatformError?: unknown }).isCommentsPlatformError === true);
}

/** A status code as the kind the service branches on. */
export function kindForStatus(status: number): CommentsErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status >= 500) return 'unavailable';
  return 'rejected';
}
