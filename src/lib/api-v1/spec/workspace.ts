import type { EndpointSpec } from './types'

/** `src/app/api/v1/workspaces/[workspaceId]/route.ts`. Plain data only: see `types.ts`. */

export const updateWorkspace: EndpointSpec = {
  method: 'PATCH',
  path: '/workspaces/{workspaceId}',
  summary: "Change a workspace's name, website, logo or settings.",
  description: 'Only the fields sent change; "" or null clears website or logoUrl, "" clears timezone. Bumps brandVersion.',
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
        timezone: { type: 'string', description: 'IANA timezone for scheduling, e.g. "Europe/Madrid"; "" clears it.' },
        preferredTimes: { type: 'array', items: { type: 'string', pattern: '^\\d{2}:\\d{2}$' }, description: 'Preferred posting times as HH:MM.' },
        tagOutboundLinks: { type: 'boolean', description: "Append UTM parameters to links on the workspace's own website when a post publishes." },
      },
    },
  },
  responses: {
    '200': { description: 'The workspace as saved.', schema: { $ref: 'Workspace' } },
  },
  codes: ['workspace_not_found', 'role_forbidden', 'invalid_body', 'invalid_name', 'invalid_website', 'invalid_logo_url', 'invalid_timezone', 'invalid_preferred_times', 'invalid_tag_outbound_links'],
  statuses: { role_forbidden: 403 },
}
