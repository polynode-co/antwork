import type { EndpointSpec } from './types'

/** `src/app/api/v1/analytics/performance/route.ts`. Plain data only: see `types.ts`. */

export const getPerformance: EndpointSpec = {
  method: 'GET',
  path: '/analytics/performance',
  summary: 'Lifetime metrics per published post, and per-platform totals, over a window.',
  description:
    'The same numbers as the analytics page and MCP get_performance. Metrics refresh every six hours. Bounded by the window and `limit`, not paged.',
  scope: 'read',
  docs: '/docs/api/performance',
  params: [
    { name: 'workspaceId', in: 'query', description: 'Required when the account has more than one workspace.', schema: { type: 'string' } },
    { name: 'days', in: 'query', description: 'Window ending now, 1 to 730. Default 30.', schema: { type: 'integer', minimum: 1, maximum: 730, default: 30 } },
    { name: 'from', in: 'query', description: 'YYYY-MM-DD, with `to`; wins over `days`.', schema: { type: 'string', format: 'date' } },
    { name: 'to', in: 'query', description: 'YYYY-MM-DD, with `from`.', schema: { type: 'string', format: 'date' } },
    { name: 'platform', in: 'query', description: 'Only this platform.', schema: { type: 'string' } },
    { name: 'accountId', in: 'query', description: 'Only this account; wins over `platform`.', schema: { type: 'string' } },
    { name: 'compare', in: 'query', description: '`true` adds `previous`: the same totals over the preceding window.', schema: { type: 'boolean' } },
    { name: 'findings', in: 'query', description: '`true` adds `findings` (and `previous`): the period comparison, top and bottom posts, best windows, follower change, today\'s position against the daily cap, and `networkWins`: which network did best on posts with a version per network.', schema: { type: 'boolean' } },
    { name: 'postId', in: 'query', description: 'Answers `VersionComparison` instead: this post\'s versions on each network ranked, where it did best. The window, `compare`, `findings` and `format` do not apply.', schema: { type: 'string' } },
    { name: 'campaignId', in: 'query', description: 'As `postId`, by the `campaignId` the versions share (on each row).', schema: { type: 'string' } },
    { name: 'limit', in: 'query', description: 'Rows, 1 to 500. Default 200.', schema: { type: 'integer', minimum: 1, maximum: 500, default: 200 } },
    { name: 'format', in: 'query', description: '`table` answers `PerformanceTable` instead: one flat row per post (account, url, likes, comments, shares, impressions, reach, saves, clicks) and each account\'s follower count and change, for a sheet or dashboard. `compare` and `findings` do not apply.', schema: { type: 'string', enum: ['table'] } },
  ],
  responses: {
    '200': {
      description: 'The report, with `format=table` the compact table, or with `postId` / `campaignId` the version comparison.',
      schema: { oneOf: [{ $ref: 'Performance' }, { $ref: 'PerformanceTable' }, { $ref: 'VersionComparison' }] },
    },
  },
  codes: ['workspace_required', 'workspace_not_found', 'invalid_filter', 'invalid_limit', 'account_not_found', 'post_not_found', 'youtube_not_available_via_api'],
  statuses: { workspace_not_found: 404, account_not_found: 404, post_not_found: 404, youtube_not_available_via_api: 403 },
}

/** `src/app/api/v1/analytics/daily/route.ts`. */
export const getDailyEngagement: EndpointSpec = {
  method: 'GET',
  path: '/analytics/daily',
  summary: 'Engagement earned per day, as a table; or one post’s per-day history.',
  description:
    'The per-day and follower tables MCP get_performance returns, from the same function. A null cell is a day not measured or a field the platform does not report; a 0 is a measured zero. `reachBasis` names what `impressions` counts, and different bases do not add, so the `all` row’s impressions is null on a mixed day. The daily rollup runs once a day.',
  scope: 'read',
  docs: '/docs/api/daily',
  params: [
    { name: 'workspaceId', in: 'query', description: 'Required when the account has more than one workspace and no `postId` is given.', schema: { type: 'string' } },
    { name: 'days', in: 'query', description: 'Trailing window in days, today included, 1 to 365. Default 30; with `postId`, the whole history.', schema: { type: 'integer', minimum: 1, maximum: 365 } },
    { name: 'postId', in: 'query', description: 'One post’s history instead of the workspace’s.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'The workspace table (with `followers`), or the post’s.', schema: { $ref: 'EngagementHistory' } },
  },
  codes: ['workspace_required', 'workspace_not_found', 'invalid_filter', 'post_not_found', 'youtube_not_available_via_api'],
  statuses: { workspace_not_found: 404, post_not_found: 404, youtube_not_available_via_api: 403 },
}
