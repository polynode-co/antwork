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

export const createWorkspace: EndpointSpec = {
  method: 'POST',
  path: '/workspaces',
  summary: 'Create a workspace.',
  scope: 'write',
  docs: '/docs/api/create-workspace',
  idempotent: true,
  body: {
    required: true,
    schema: {
      type: 'object',
      required: ['name'],
      additionalProperties: false,
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 60 },
        website: { type: 'string', description: 'https URL; a bare host gets https://.' },
      },
    },
  },
  responses: {
    '201': { description: 'The new workspace.', schema: { $ref: 'Workspace' } },
  },
  codes: ['invalid_body', 'invalid_name', 'invalid_website', 'account_under_review', 'workspace_limit', 'idempotency_in_flight', 'idempotency_key_reused'],
  statuses: { account_under_review: 403, workspace_limit: 402 },
}
