import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/comments/route.ts`. Plain data only: see `types.ts`. */

const postIdParam = { name: 'postId', in: 'path', required: true, description: 'A published post id.', schema: { type: 'string' } } as const

const REFUSALS = ['post_not_found', 'comments_requires_upgrade', 'not_published', 'comments_unsupported', 'reconnect_for_comments', 'account_inactive', 'platform_error'] as const
const REFUSAL_STATUSES = {
  comments_requires_upgrade: 402,
  not_published: 409,
  comments_unsupported: 409,
  reconnect_for_comments: 409,
  account_inactive: 409,
  platform_error: 502,
}

export const listPostComments: EndpointSpec = {
  method: 'GET',
  path: '/posts/{postId}/comments',
  summary: 'Read the comments on a published post.',
  description:
    "Read live from the network: newest first, each with its replies one level deep. X, Mastodon, Bluesky, LinkedIn company pages and YouTube today; Instagram, Facebook and Threads where Antwork's access holds their comment permissions (otherwise 409 `comments_unsupported`; an account connected before the permission was asked answers 409 `reconnect_for_comments` until it is reconnected); TikTok, Pinterest, Discord, Telegram, Google Business Profile, Slack and LinkedIn personal profiles do not share comments with apps (409 `comments_unsupported`). X bills every reply read, so there a read returns at most 50, the first page is kept for 10 minutes (`cachedAt` when served from it; a reply through Antwork clears it), and the search reaches back 7 days: an older post answers `olderThanSearchWindow: true` and a `note`, because earlier replies are missing, not absent. `reply.allowed` says whether this network takes replies from Antwork.",
  scope: 'read',
  docs: '/docs/api/get-post',
  params: [
    postIdParam,
    { name: 'limit', in: 'query', description: 'Comments to return, 1-50. Default 20.', schema: { type: 'integer', minimum: 1, maximum: 50 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'The comments.', schema: { $ref: 'CommentList' } },
  },
  codes: ['invalid_limit', ...REFUSALS],
  statuses: REFUSAL_STATUSES,
}

export const replyToPostComment: EndpointSpec = {
  method: 'POST',
  path: '/posts/{postId}/comments',
  summary: 'Reply to a comment, or to the post.',
  description:
    'Posts the reply at once, in public, as the account the post went out from. Without `commentId` it answers the post itself. The text is held to the network\'s character limit. A reply cannot be undone through the API.',
  scope: 'write',
  docs: '/docs/api/get-post',
  params: [postIdParam],
  body: { required: true, schema: { $ref: 'CommentReplyBody' } },
  responses: {
    '201': { description: 'The reply, as the network stored it.', schema: { $ref: 'CommentReplied' } },
  },
  codes: ['invalid_body', 'invalid_text', ...REFUSALS, 'idempotency_in_flight', 'idempotency_key_reused'],
  statuses: REFUSAL_STATUSES,
  idempotent: true,
}
