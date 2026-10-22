import type { EndpointSpec } from './types'

/** `src/app/api/v1/workspaces/route.ts`. Plain data only: see `types.ts`. */

export const listWorkspaces: EndpointSpec = {
  method: 'GET',
  path: '/workspaces',
  summary: 'Every workspace the key owner has, oldest first.',
  scope: 'read',
  docs: '/docs/api/list-workspaces',
  responses: {
    '200': { description: 'Every usable workspace; not paged.', schema: { $ref: 'WorkspaceList' } },
  },
  codes: [],
}
