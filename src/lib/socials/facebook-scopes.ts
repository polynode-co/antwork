/**
 * The permissions the Facebook connect dialog asks for.
 *
 *
 * So it is requested only for the accounts below: the founder's, and
 * review-account@example.test, a test account that has
 * to keep exercising the permission. Everyone else gets the three
 * page scopes, which is enough to connect and publish. Their
 * post stats read as unavailable, which `fetchPagePostMetrics` already reports
 * as `unreadablePost` rather than as zeros.
 *
 * To ask everyone for `read_insights`, delete the list and request it for
 * everyone. Accounts connected in between pick it up on their next reconnect
 * (`auth_type=rerequest`, see the connect route).
 */
const READ_INSIGHTS_USER_IDS: ReadonlySet<string> = new Set([
  'RedactedUid03000000000000000', // review-account@example.test
  'RedactedUid05000000000000000', // tester-1@example.com
  'RedactedUid06000000000000000', // iker.gonzalez@antwork.io
])

export function facebookConnectScopes(options: {
  userId: string
  businessAccess: boolean
}): string[] {
  return [
    'pages_show_list',
    'pages_manage_posts',
    'pages_read_engagement',
    ...(READ_INSIGHTS_USER_IDS.has(options.userId) ? ['read_insights'] : []),
    ...(options.businessAccess ? ['business_management'] : []),
  ]
}
