import type { EndpointSpec } from './types'

/** `src/app/api/v1/media/[mediaId]/route.ts`. Plain data only: see `types.ts`. */

export const deleteMedia: EndpointSpec = {
  method: 'DELETE',
  path: '/media/{mediaId}',
  summary: 'Remove a file from the media library. Refused while a post uses it.',
  scope: 'media',
  docs: '/docs/api/delete-media',
  params: [{ name: 'mediaId', in: 'path', required: true, description: 'A media id from GET /media.', schema: { type: 'string' } }],
  responses: {
    '200': { description: 'Deleted.', schema: { $ref: 'MediaDeleted' } },
  },
  codes: ['media_not_found', 'media_in_use'],
  statuses: { media_in_use: 409 },
}
