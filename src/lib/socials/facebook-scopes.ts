import { inScopeReview } from './scope-review'

/**
 * The permissions the Facebook connect dialog asks for.
 *
 *
 * So it is requested only for the accounts in `scope-review.ts`: the founder's, and
 * review-account@example.test, a test account that has
 * to keep exercising the permission. Everyone else gets the three
 * page scopes, which is enough to connect and publish. Their
 * post stats read as unavailable, which `fetchPagePostMetrics` already reports
 * as `unreadablePost` rather than as zeros.
 *
 * To ask everyone for `read_insights`, drop the `inScopeReview` check and
 * request it for everyone. Accounts connected in between pick it up on their next reconnect
 * (`auth_type=rerequest`, see the connect route).
 */
export function facebookConnectScopes(options: {
  userId: string
  businessAccess: boolean
}): string[] {
  return [
    'pages_show_list',
    'pages_manage_posts',
    'pages_read_engagement',
    ...(inScopeReview(options.userId) ? ['read_insights'] : []),
    ...(options.businessAccess ? ['business_management'] : []),
  ]
}
