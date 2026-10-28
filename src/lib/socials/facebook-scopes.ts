import { FACEBOOK_COMMENTS_SCOPES, metaCommentsRequestedFor } from './meta-comments-scopes'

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
 * The comment permissions (`pages_manage_engagement`, `pages_read_user_content`)
 * are asked only of `userId`s in `scope-review.ts` until
 * `META_COMMENTS_LIVE` flips (`meta-comments-scopes.ts`).
 */
export function facebookConnectScopes(options: { businessAccess: boolean; userId?: string | null }): string[] {
  return [
    'pages_show_list',
    'pages_manage_posts',
    'pages_read_engagement',
    'read_insights',
    ...(metaCommentsRequestedFor(options.userId) ? FACEBOOK_COMMENTS_SCOPES : []),
    ...(options.businessAccess ? ['business_management'] : []),
  ]
}
