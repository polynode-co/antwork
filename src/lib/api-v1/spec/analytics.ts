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
    { name: 'limit', in: 'query', description: 'Rows, 1 to 500. Default 200.', schema: { type: 'integer', minimum: 1, maximum: 500, default: 200 } },
  ],
  responses: {
    '200': { description: 'The report.', schema: { $ref: 'Performance' } },
  },
  codes: ['workspace_required', 'workspace_not_found', 'invalid_filter', 'invalid_limit', 'account_not_found'],
  statuses: { workspace_not_found: 404, account_not_found: 404 },
}
