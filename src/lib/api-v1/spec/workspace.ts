import type { EndpointSpec } from './types'

/** `src/app/api/v1/workspaces/[workspaceId]/route.ts`. Plain data only: see `types.ts`. */

export const updateWorkspace: EndpointSpec = {
  method: 'PATCH',
  path: '/workspaces/{workspaceId}',
  summary: "Change a workspace's name, website or logo.",
  description: 'Only the fields sent change; "" or null clears website or logoUrl. Bumps brandVersion.',
  scope: 'write',
  docs: '/docs/api/update-workspace',
  params: [{ name: 'workspaceId', in: 'path', required: true, description: 'A workspace id.', schema: { type: 'string' } }],
  body: {
    required: true,
    schema: {
      type: 'object',
      minProperties: 1,
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        website: { type: ['string', 'null'], description: 'https URL, or "" / null to clear.' },
        logoUrl: { type: ['string', 'null'], description: 'https URL, or "" / null to clear.' },
      },
    },
  },
  responses: {
    '200': { description: 'The workspace as saved.', schema: { $ref: 'Workspace' } },
  },
  codes: ['workspace_not_found', 'invalid_body', 'invalid_name', 'invalid_website', 'invalid_logo_url'],
}
