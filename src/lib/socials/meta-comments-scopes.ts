import { inScopeReview } from './scope-review';

/**
 * The permissions Instagram, Facebook and Threads need before Antwork can read
 * and answer the comments on a published post.
 *
 *   Instagram (Instagram Login)  instagram_business_manage_comments
 *     GET /{media-id}/comments, POST /{comment-id}/replies, POST /{media-id}/comments
 *   Instagram (Unified Login)    instagram_manage_comments, the same edges on graph.facebook.com
 *   Facebook (Page token)        pages_read_user_content (read what visitors wrote)
 *                                pages_manage_engagement (reply as the Page)
 *   Threads                      threads_read_replies (read), threads_manage_replies (reply)
 *
 * `META_COMMENTS_APPROVED` lists the permissions asked of everyone at connect.
 * Any other is asked only of the accounts in `scope-review.ts`: a permission
 * that has not passed review is grantable only to people with a role on the
 * Meta app, and asking anyone else stops them at Meta's dialog.
 *
 * THE SWITCH: to ask everyone for a permission, add it to
 * the list below:
 *
 * `META_COMMENTS_APPROVED`. The connect routes then ask everyone for it, and
 * the comments registry (`src/lib/comments/registry.ts`) opens the action it
 * gates; an account connected before that answers `reconnect_for_comments`
 * with the scopes it lacks, and a reconnect grants them.
 */
export const META_COMMENTS_APPROVED: ReadonlySet<string> = new Set([
  'instagram_business_manage_comments',
  // Not 'instagram_manage_comments' (Unified Login) (#3283). Its connect asks
  // for it through the Meta dashboard configuration (`instagram-unified-login.ts`) whatever this list says; this list only
  // opens the comments registry and first comments for it.
  'pages_read_user_content',
  'threads_read_replies',
]);

export const INSTAGRAM_COMMENTS_SCOPES = ['instagram_business_manage_comments'] as const;
/** The same permission under Unified Login (graph.facebook.com), named the Facebook Login way. */
export const INSTAGRAM_UNIFIED_COMMENTS_SCOPES = ['instagram_manage_comments'] as const;

/** The comment permission an Instagram account's token carries, by how it was connected. */
export function instagramCommentsScopesFor(
  account: { loginType?: string | null } | null | undefined,
): readonly string[] {
  return account?.loginType === 'unified_login' ? INSTAGRAM_UNIFIED_COMMENTS_SCOPES : INSTAGRAM_COMMENTS_SCOPES;
}

export const FACEBOOK_COMMENTS_READ_SCOPES = ['pages_read_user_content'] as const;
export const FACEBOOK_COMMENTS_REPLY_SCOPES = ['pages_manage_engagement'] as const;
export const FACEBOOK_COMMENTS_SCOPES = [...FACEBOOK_COMMENTS_REPLY_SCOPES, ...FACEBOOK_COMMENTS_READ_SCOPES] as const;
export const THREADS_COMMENTS_READ_SCOPES = ['threads_read_replies'] as const;
export const THREADS_COMMENTS_REPLY_SCOPES = ['threads_manage_replies'] as const;
export const THREADS_COMMENTS_SCOPES = [...THREADS_COMMENTS_READ_SCOPES, ...THREADS_COMMENTS_REPLY_SCOPES] as const;

/** Whether this user is asked for `scope` at connect: in `META_COMMENTS_APPROVED`, or listed in `scope-review.ts`. */
export function metaCommentScopeRequestedFor(scope: string, userId: string | null | undefined): boolean {
  return META_COMMENTS_APPROVED.has(scope) || inScopeReview(userId);
}

/** Whether this user is asked for every one of `scopes` at connect. */
export function metaCommentScopesRequestedFor(scopes: readonly string[], userId: string | null | undefined): boolean {
  return scopes.every((scope) => metaCommentScopeRequestedFor(scope, userId));
}

/**
 * The Meta networks where this user's accounts can comment (a reply, or the
 * first comment at publish): those whose reply scope they are asked for.
 * `instagram` is Instagram Login; Unified Login Instagram accounts have their
 * own key (`INSTAGRAM_UNIFIED_FIRST_COMMENT_KEY`, `firstCommentAccessKey`),
 * since the two logins' comment permissions are listed separately.
 */
export function metaCommentReplyPlatformsFor(userId: string | null | undefined): Array<'instagram' | 'instagram:unified_login' | 'facebook' | 'threads'> {
  return [
    ...(metaCommentScopesRequestedFor(INSTAGRAM_COMMENTS_SCOPES, userId) ? (['instagram'] as const) : []),
    ...(metaCommentScopesRequestedFor(INSTAGRAM_UNIFIED_COMMENTS_SCOPES, userId) ? (['instagram:unified_login'] as const) : []),
    ...(metaCommentScopesRequestedFor(FACEBOOK_COMMENTS_REPLY_SCOPES, userId) ? (['facebook'] as const) : []),
    ...(metaCommentScopesRequestedFor(THREADS_COMMENTS_REPLY_SCOPES, userId) ? (['threads'] as const) : []),
  ];
}

/** The subset of `scopes` a connect asks this user for. */
export function metaCommentScopesToRequest(scopes: readonly string[], userId: string | null | undefined): string[] {
  return scopes.filter((scope) => metaCommentScopeRequestedFor(scope, userId));
}
