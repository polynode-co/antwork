import type { SocialAccount } from '@/types/database';
import {
  FACEBOOK_COMMENTS_REPLY_SCOPES,
  THREADS_COMMENTS_REPLY_SCOPES,
  metaCommentScopesRequestedFor,
} from '@/lib/socials/meta-comments-scopes';

/**
 * Hiding and unhiding comments on a published post (#3279).
 *
 *   Threads   POST /{reply-id}/manage_reply (hide=true|false)   threads_manage_replies
 *             top-level replies only: a nested reply follows its parent
 *   Facebook  POST /{comment-id} (is_hidden=true|false)          pages_manage_engagement
 *             any comment by someone else on the Page's post
 *
 * The same permissions a reply needs, so the same switch: until one is in `META_COMMENTS_APPROVED` (`meta-comments-scopes.ts`) it is
 * asked only of the accounts `scope-review.ts` lists, and only they are
 * offered hide / unhide on that network.
 */
const MODERATION_SCOPES: Record<string, readonly string[]> = {
  threads: THREADS_COMMENTS_REPLY_SCOPES,
  facebook: FACEBOOK_COMMENTS_REPLY_SCOPES,
};

/** Whether this account's comments can be hidden and unhidden through Antwork. */
export function canModerateComments(
  platform: string,
  account: Pick<SocialAccount, 'ownerId'> | null | undefined,
): boolean {
  const scopes = MODERATION_SCOPES[platform];
  return Boolean(scopes) && metaCommentScopesRequestedFor(scopes, account?.ownerId);
}

export const MODERATION_UNAVAILABLE_MESSAGE =
  "Hiding comments through Antwork isn't available on this network yet. The user can hide a comment in the network's own app.";
