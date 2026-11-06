import { inScopeReview } from './scope-review';

/**
 * The permissions Instagram, Facebook and Threads need before Antwork can read
 * and answer the comments on a published post.
 *
 * the founder's and review-account@example.test.
 *
 * THE SWITCH: once all six are granted, set `META_COMMENTS_LIVE` to true.
 * Then every connect asks for them, and the comments registry
 * (`src/lib/comments/registry.ts`) stops answering "coming soon" to everyone
 * else: an account connected before that answers `reconnect_for_comments`
 * with the scopes it lacks, and a reconnect grants them.
 *
 *   Instagram (Instagram Login)  instagram_business_manage_comments
 *     GET /{media-id}/comments, POST /{comment-id}/replies, POST /{media-id}/comments
 *   Facebook (Page token)        pages_read_user_content (read what visitors wrote)
 *                                pages_manage_engagement (reply as the Page)
 *   Threads                      threads_read_replies, threads_manage_replies
 */
export const META_COMMENTS_LIVE = false;

export const INSTAGRAM_COMMENTS_SCOPES = ['instagram_business_manage_comments'] as const;
/** The same permission under Unified Login (graph.facebook.com), named the Facebook Login way. */
export const INSTAGRAM_UNIFIED_COMMENTS_SCOPES = ['instagram_manage_comments'] as const;

/** The comment permission an Instagram account's token carries, by how it was connected. */
export function instagramCommentsScopesFor(
  account: { loginType?: string | null } | null | undefined,
): readonly string[] {
  return account?.loginType === 'unified_login' ? INSTAGRAM_UNIFIED_COMMENTS_SCOPES : INSTAGRAM_COMMENTS_SCOPES;
}
export const FACEBOOK_COMMENTS_SCOPES = ['pages_manage_engagement', 'pages_read_user_content'] as const;
export const THREADS_COMMENTS_SCOPES = ['threads_read_replies', 'threads_manage_replies'] as const;

/**
 * Whether this user is asked for the comment permissions at connect, and so
 * whether their accounts can show comments at all. Asked is not granted: an
 * account connected before the user was asked answers Meta's permission
 * error, which the adapters turn into `reconnect_for_comments`.
 */
export function metaCommentsRequestedFor(userId: string | null | undefined): boolean {
  return META_COMMENTS_LIVE || inScopeReview(userId);
}
