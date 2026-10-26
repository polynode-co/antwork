import type { EndpointSpec } from './types'

/** `src/app/api/v1/usage/route.ts`. Plain data only: see `types.ts`. */

export const getUsage: EndpointSpec = {
  method: 'GET',
  path: '/usage',
  summary: 'Your plan and quota position: posts this cycle and workspaces.',
  description:
    'The numbers MCP list_workspaces reports, from the functions the enforcement uses. Daily per-account caps are on GET /accounts/{id}.',
  scope: 'read',
  docs: '/docs/api/usage',
  responses: {
    '200': { description: 'The usage.', schema: { $ref: 'Usage' } },
  },
  codes: [],
}
