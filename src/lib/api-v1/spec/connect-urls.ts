import type { EndpointSpec } from './types'

/** `src/app/api/v1/workspaces/[workspaceId]/connect-urls/route.ts`. Plain data only: see `types.ts`. */

export const getConnectUrls: EndpointSpec = {
  method: 'GET',
  path: '/workspaces/{workspaceId}/connect-urls',
  summary: 'A link per platform that connects or reconnects an account to this workspace.',
  description: 'OAuth happens in the browser of whoever opens the link. Links work for 15 minutes (`expiresAt`).',
  scope: 'read',
  docs: '/docs/api/connect-urls',
  params: [{ name: 'workspaceId', in: 'path', required: true, description: 'A workspace id.', schema: { type: 'string' } }],
  responses: {
    '200': { description: 'The links.', schema: { $ref: 'ConnectUrls' } },
  },
  codes: ['workspace_not_found'],
}
