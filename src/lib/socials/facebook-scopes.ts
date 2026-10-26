/**
 * The permissions the Facebook connect dialog asks for.
 *
 * `read_insights` is requested from everyone.
 *
 * Pages connected before the connect asked for it lack it until they reconnect
 * (`auth_type=rerequest`, see the connect route). Until then their post stats
 * read as unavailable, which `fetchPagePostMetrics` reports as
 * `unreadablePost` rather than as zeros.
 */
export function facebookConnectScopes(options: { businessAccess: boolean }): string[] {
  return [
    'pages_show_list',
    'pages_manage_posts',
    'pages_read_engagement',
    'read_insights',
    ...(options.businessAccess ? ['business_management'] : []),
  ]
}
