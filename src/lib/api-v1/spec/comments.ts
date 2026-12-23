import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/comments/route.ts`. Plain data only: see `types.ts`. */

const postIdParam = { name: 'postId', in: 'path', required: true, description: 'A published post id.', schema: { type: 'string' } } as const

const REFUSALS = ['post_not_found', 'comments_requires_upgrade', 'not_published', 'comments_unsupported', 'reconnect_for_comments', 'account_inactive', 'platform_error', 'youtube_not_available_via_api'] as const
const REFUSAL_STATUSES = {
  youtube_not_available_via_api: 403,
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

/** `src/app/api/v1/posts/comments/route.ts`. The bound is held to `batch-limits.ts` by `api-v1-batch-limits.test.ts`. */
export const listPostsComments: EndpointSpec = {
  method: 'GET',
  path: '/posts/comments',
  summary: 'Read the comments on several published posts.',
  description:
    'GET /posts/{postId}/comments for each post in `ids`, at most 5: fewer than a plain read, because every post is a live read of its network. Each post is answered alone: its comments, or a `post_error` with the code the one-post call would have answered (`comments_unsupported`, `not_published`…). The call is one request against the rate limit. There is no cursor here; page one post with GET /posts/{postId}/comments. 200 when any post was read; when none was, the first error with its status, and the rows still in `posts`.',
  scope: 'read',
  docs: '/docs/api/batch',
  params: [
    { name: 'ids', in: 'query', required: true, description: 'Published post ids separated by commas, at most 5.', schema: { type: 'string' } },
    { name: 'limit', in: 'query', description: 'Comments to return per post, 1-50. Default 20.', schema: { type: 'integer', minimum: 1, maximum: 50 } },
  ],
  responses: {
    '200': { description: 'Each post\'s comments, or its error.', schema: { $ref: 'PostCommentsBatch' } },
  },
  codes: ['invalid_filter', 'invalid_limit', 'too_many_posts', ...REFUSALS],
  statuses: { ...REFUSAL_STATUSES, post_not_found: 404 },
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

export const setPostCommentHidden: EndpointSpec = {
  method: 'PATCH',
  path: '/posts/{postId}/comments',
  summary: 'Hide or unhide a comment on a published post.',
  description:
    "Hides (`hidden: true`) or unhides a comment on the network, as the account the post went out from. A hidden comment stays on the network, seen only by its author and the account. Threads hides replies to the post itself (a reply under one follows it); Facebook hides any visitor's comment on the Page's post. They need `threads_manage_replies` and `pages_manage_engagement` respectively: without them, and on every other network, 409 `comments_unsupported`. `moderation.allowed` on GET /posts/{postId}/comments says whether it is available, and each comment's `canHide` which ones.",
  scope: 'write',
  docs: '/docs/api/get-post',
  params: [postIdParam],
  body: { required: true, schema: { $ref: 'CommentHiddenBody' } },
  responses: {
    '200': { description: 'The comment\'s new state.', schema: { $ref: 'CommentHiddenSet' } },
  },
  codes: ['invalid_body', ...REFUSALS],
  statuses: REFUSAL_STATUSES,
}

/** `src/app/api/v1/accounts/[accountId]/comments/route.ts` (#3367). */
const accountIdParam = { name: 'accountId', in: 'path', required: true, description: 'An account id from GET /accounts.', schema: { type: 'string' } } as const

const ACCOUNT_POST_REFUSALS = ['account_not_found', 'not_own_post', 'comments_requires_upgrade', 'comments_unsupported', 'reconnect_for_comments', 'platform_error', 'youtube_not_available_via_api'] as const
const ACCOUNT_POST_STATUSES = {
  youtube_not_available_via_api: 403,
  not_own_post: 404,
  comments_requires_upgrade: 402,
  comments_unsupported: 409,
  reconnect_for_comments: 409,
  platform_error: 502,
}

export const listAccountPostComments: EndpointSpec = {
  method: 'GET',
  path: '/accounts/{accountId}/comments',
  summary: "Read the comments on one of the account's own posts, published through Antwork or not.",
  description:
    "The post is addressed by the `id` POST /accounts/{accountId}/platform-posts:fetch gave it, or its `permalink`. It must be one of the account's 25 newest posts on the network (100 on Instagram and TikTok, which page back): any other, another person's included, answers 404 `not_own_post`. Otherwise the same read as GET /posts/{postId}/comments: the same networks, plan, X limits and cache. An account that is not one of yours answers 404 `account_not_found`.",
  scope: 'read',
  docs: '/docs/api/platform-posts',
  params: [
    accountIdParam,
    { name: 'platformPostId', in: 'query', required: true, description: 'The post `id` from platform-posts:fetch, or its permalink.', schema: { type: 'string' } },
    { name: 'limit', in: 'query', description: 'Comments to return, 1-50. Default 20.', schema: { type: 'integer', minimum: 1, maximum: 50 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'The comments.', schema: { $ref: 'AccountPostCommentList' } },
  },
  codes: ['invalid_filter', 'invalid_limit', ...ACCOUNT_POST_REFUSALS],
  statuses: ACCOUNT_POST_STATUSES,
}

export const replyToAccountPostComment: EndpointSpec = {
  method: 'POST',
  path: '/accounts/{accountId}/comments',
  summary: "Reply to a comment on one of the account's own posts, or to the post, published through Antwork or not.",
  description:
    "Posts the reply at once, in public, as the account. Without `commentId` it answers the post itself. The post is checked as for GET /accounts/{accountId}/comments (404 `not_own_post` otherwise), and the text is held to the network's character limit. A reply cannot be undone through the API.",
  scope: 'write',
  docs: '/docs/api/platform-posts',
  params: [accountIdParam],
  body: { required: true, schema: { $ref: 'AccountCommentReplyBody' } },
  responses: {
    '201': { description: 'The reply, as the network stored it.', schema: { $ref: 'AccountCommentReplied' } },
  },
  codes: ['invalid_body', 'invalid_text', ...ACCOUNT_POST_REFUSALS, 'idempotency_in_flight', 'idempotency_key_reused'],
  statuses: ACCOUNT_POST_STATUSES,
  idempotent: true,
}
