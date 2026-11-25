/**
 * Which post a comments call is about (#3367): an Antwork post id, or a post
 * on a connected account's network, published through Antwork or not, by the
 * id fetch_platform_posts gave it (or its permalink).
 */
export interface AccountPostRef {
  accountId: string;
  platformPostId: string;
}

/** An Antwork post id, or an account's own post on its network. */
export type CommentsPostRef = string | AccountPostRef;

/**
 * The post a request body names: `postId`, or `accountId` with
 * `platformPostId` (both strings). Null when it names neither, or both.
 */
export function commentsPostRefFrom(body: Record<string, unknown>): CommentsPostRef | null {
  const { postId, accountId, platformPostId } = body;
  const hasAccountPost = accountId != null || platformPostId != null;
  if (typeof postId === 'string' && postId) return hasAccountPost ? null : postId;
  if (postId != null) return null;
  if (typeof accountId === 'string' && accountId && typeof platformPostId === 'string' && platformPostId) {
    return { accountId, platformPostId };
  }
  return null;
}
