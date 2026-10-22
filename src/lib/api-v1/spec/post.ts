import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/route.ts`. Plain data only: see `types.ts`. */

const postId = { name: 'postId', in: 'path', required: true, description: 'A post id.', schema: { type: 'string' } } as const

export const getPost: EndpointSpec = {
  method: 'GET',
  path: '/posts/{postId}',
  summary: 'One post, and what became of it.',
  scope: 'read',
  docs: '/docs/api/get-post',
  params: [postId],
  responses: {
    '200': { description: 'The post, with links into the web composer.', schema: { $ref: 'PostDetail' } },
  },
  codes: ['post_not_found'],
}

export const deletePost: EndpointSpec = {
  method: 'DELETE',
  path: '/posts/{postId}',
  summary: 'Cancel or remove a post, and optionally the live one.',
  scope: 'write',
  docs: '/docs/api/delete-post',
  params: [
    postId,
    { name: 'deleteFromPlatform', in: 'query', description: '`true` also deletes the published post on the platform.', schema: { type: 'boolean', default: false } },
  ],
  responses: {
    '200': { description: 'Deleted.', schema: { $ref: 'PostDeleted' } },
  },
  codes: ['post_not_found'],
}
