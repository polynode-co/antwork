import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/media/route.ts`. Plain data only: see `types.ts`. */

export const setPostMedia: EndpointSpec = {
  method: 'PUT',
  path: '/posts/{postId}/media',
  summary: "Set a post's media, in order.",
  description:
    "The post's media becomes exactly `media`: reorder, trim, or `[]` to clear it. Each is a library media id or URL, and must be in this workspace's media library; one already on the post is always accepted. Sending the same list twice changes nothing, so no Idempotency-Key is read.",
  scope: 'media',
  docs: '/docs/api/update-post',
  params: [{ name: 'postId', in: 'path', required: true, description: 'A post id.', schema: { type: 'string' } }],
  body: { required: true, schema: { $ref: 'PostMedia' } },
  responses: {
    '200': { description: 'The post with its new media.', schema: { $ref: 'PostDetail' } },
  },
  codes: ['invalid_body', 'invalid_media', 'media_not_found', 'media_not_in_library', 'post_not_found', 'post_already_published', 'post_not_editable'],
  statuses: { post_already_published: 409, post_not_editable: 409, media_not_found: 400 },
}
