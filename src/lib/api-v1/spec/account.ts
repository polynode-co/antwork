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
  codes: ['account_not_found', 'invalid_filter', 'platform_read_rate_limited'],
  statuses: { platform_read_rate_limited: 429 },
}

/** `src/app/api/v1/accounts/[accountId]/platform-posts:fetch/route.ts`. */
export const fetchPlatformPosts: EndpointSpec = {
  method: 'POST',
  path: '/accounts/{accountId}/platform-posts:fetch',
  summary: 'The account’s recent posts read back from the platform itself, with metrics and permalinks.',
  description:
    'MCP fetch_platform_posts for one account. A POST because it spends the account’s platform API quota; at most 10 per key per 10 minutes. A LinkedIn personal profile cannot be read back and answers `unsupported: true`.',
  scope: 'read',
  docs: '/docs/api/platform-posts',
  params: [{ name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } }],
  body: { required: false, schema: { $ref: 'PlatformPostsFetch' } },
  responses: {
    '200': { description: 'The posts.', schema: { $ref: 'PlatformPosts' } },
  },
  codes: ['invalid_body', 'invalid_limit', 'account_not_found', 'account_inactive', 'token_invalid', 'platform_read_rate_limited'],
  statuses: { account_inactive: 409, token_invalid: 409, platform_read_rate_limited: 429 },
}
