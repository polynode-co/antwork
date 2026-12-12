import type { EndpointSpec } from './types'

/** `src/app/api/v1/accounts/[accountId]/route.ts`. Plain data only: see `types.ts`. */

export const getAccount: EndpointSpec = {
  method: 'GET',
  path: '/accounts/{accountId}',
  summary: 'One account, the settings a post to it takes, its Pinterest boards and its daily cap; on request its recent posts and best times.',
  scope: 'read',
  docs: '/docs/api/get-account',
  params: [
    { name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } },
    {
      name: 'include',
      in: 'query',
      description: 'Comma-separated: `recentPosts` (the account’s posts, its voice; may read the platform, so it counts toward the platform-read limit) and `bestTimes`.',
      schema: { type: 'string' },
    },
  ],
  responses: {
    '200': { description: 'The account.', schema: { $ref: 'AccountDetail' } },
  },
  codes: ['account_not_found', 'invalid_filter', 'platform_read_rate_limited', 'youtube_not_available_via_api'],
  statuses: { platform_read_rate_limited: 429, youtube_not_available_via_api: 403 },
}

/** PATCH in `src/app/api/v1/accounts/[accountId]/route.ts`. */
export const updateAccount: EndpointSpec = {
  method: 'PATCH',
  path: '/accounts/{accountId}',
  summary: 'Set the account’s own posting rules: a daily maximum, a minimum gap between posts, and weekly posting slots.',
  description:
    'Enforced like the platform caps: a post that breaks one is refused with `account_limit_reached` and `nextFreeAt`. `slots` are what `scheduledFor: "next_slot"` fills. The same settings as the web’s posting schedule and MCP `update_workspace(account_posting=…)`.',
  scope: 'write',
  docs: '/docs/api/get-account',
  params: [{ name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } }],
  body: { required: true, schema: { $ref: 'AccountUpdate' } },
  responses: {
    '200': { description: 'The account with its settings as saved.', schema: { $ref: 'AccountDetail' } },
  },
  codes: ['invalid_body', 'account_not_found', 'invalid_posting_settings', 'role_forbidden', 'youtube_not_available_via_api'],
  statuses: { role_forbidden: 403, youtube_not_available_via_api: 403 },
}

/** `src/app/api/v1/accounts/[accountId]/platform-posts:fetch/route.ts`. */
export const fetchPlatformPosts: EndpointSpec = {
  method: 'POST',
  path: '/accounts/{accountId}/platform-posts:fetch',
  summary: 'The account’s recent posts read back from the platform itself, with metrics and permalinks.',
  description:
    'MCP fetch_platform_posts for one account. A POST because it spends the account’s platform API quota; at most 10 per key per 10 minutes. A LinkedIn personal profile cannot be read back and answers `unsupported: true`. Instagram and TikTok answer `nextCursor` while the account has older posts; send it back as `cursor` for the next page. With `source` "search" (`query`) or "account" (`handle`) it reads other people’s public posts on this account’s network instead (X, YouTube, Bluesky, Mastodon; Instagram by creator only, on an account connected with the Facebook-based login; paid plans), ranked by `outlierScore`, and answers `DiscoveredPosts`.',
  scope: 'read',
  docs: '/docs/api/platform-posts',
  params: [{ name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } }],
  body: { required: false, schema: { $ref: 'PlatformPostsFetch' } },
  responses: {
    '200': { description: 'The posts: `PlatformPosts`, or `DiscoveredPosts` with `source` "search" or "account".', schema: { oneOf: [{ $ref: 'PlatformPosts' }, { $ref: 'DiscoveredPosts' }] } },
  },
  codes: [
    'invalid_body',
    'invalid_limit',
    'invalid_cursor',
    'account_not_found',
    'account_inactive',
    'token_invalid',
    'platform_read_rate_limited',
    'discovery_requires_upgrade',
    'discovery_x_weekly_limit',
    'creator_not_found',
    'instagram_reconnect_for_discovery',
    'platform_error',
    'youtube_not_available_via_api',
  ],
  statuses: {
    youtube_not_available_via_api: 403,
    account_inactive: 409,
    token_invalid: 409,
    platform_read_rate_limited: 429,
    discovery_requires_upgrade: 402,
    discovery_x_weekly_limit: 429,
    creator_not_found: 404,
    instagram_reconnect_for_discovery: 409,
    platform_error: 502,
  },
}
