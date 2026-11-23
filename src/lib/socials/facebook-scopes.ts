import { FACEBOOK_COMMENTS_SCOPES, metaCommentScopesToRequest } from './meta-comments-scopes'

/**
 * The permissions the Facebook connect dialog asks for.
 *
 * `read_insights` is requested from everyone.
 *
 * Pages connected before the connect asked for it lack it until they reconnect
 * (`auth_type=rerequest`, see the connect route). Until then their post stats
 * read as unavailable, which `fetchPagePostMetrics` reports as
 * `unreadablePost` rather than as zeros.
 *
 * The comment permissions: `pages_read_user_content` (read what visitors wrote)
 * is asked of everyone; `pages_manage_engagement` (reply as the Page) is asked
 * only of `userId`s in `scope-review.ts` unless it is in `META_COMMENTS_APPROVED`
 * (`meta-comments-scopes.ts`). A Page connected before the read scope was asked
 * for lacks it until it reconnects: Meta's #10 / #200 then reads as
 * `reconnect_for_comments`.
 */
export function facebookConnectScopes(options: { businessAccess: boolean; userId?: string | null }): string[] {
  return [
    'pages_show_list',
    'pages_manage_posts',
    'pages_read_engagement',
    'read_insights',
    ...metaCommentScopesToRequest(FACEBOOK_COMMENTS_SCOPES, options.userId),
    ...(options.businessAccess ? ['business_management'] : []),
  ]
}
