import type { EndpointSpec } from './types'

/** `src/app/api/v1/media/route.ts`. Plain data only: see `types.ts`. */

export const listMedia: EndpointSpec = {
  method: 'GET',
  path: '/media',
  summary: 'The workspace media library, newest first.',
  scope: 'read',
  docs: '/docs/api/list-media',
  params: [
    { name: 'workspaceId', in: 'query', description: 'Required when the account has more than one workspace.', schema: { type: 'string' } },
    { name: 'type', in: 'query', description: '`image`, `video` or `document` (`pdf` is accepted for `document`).', schema: { type: 'string', enum: ['image', 'video', 'document', 'pdf'] } },
    { name: 'limit', in: 'query', description: 'Page size, 1 to 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'One page of media.', schema: { $ref: 'MediaList' } },
  },
  codes: ['workspace_required', 'workspace_not_found', 'invalid_filter', 'invalid_limit', 'invalid_cursor'],
  statuses: { workspace_not_found: 404 },
}
