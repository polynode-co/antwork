import type { EndpointSpec } from './types'

/**
 * `src/app/api/v1/posts/{publish,unschedule,delete}/route.ts`: several stored
 * posts in one request (#3096). Plain data only: see `types.ts`, which is why
 * the bounds are written out here; `api-v1-batch-limits.test.ts` holds them to
 * `src/lib/api-v1/batch-limits.ts`.
 */

const ONE_REQUEST =
  'Each post is answered alone: one that is missing or refused does not hold the others back. The call is one request against the rate limit, whatever the number of posts.'

export const schedulePosts: EndpointSpec = {
  method: 'POST',
  path: '/posts/schedule',
  summary: 'Schedule several stored posts, each at its own time, or move scheduled ones.',
  description:
    `POST /posts/{postId}/schedule for each post, at most 25. Two forms: \`postIds\` with one \`scheduledFor\` for all of them, or \`schedules\`, one \`{postId, scheduledFor}\` per post. \`"next_slot"\` puts a post in its account's next free posting slot. ${ONE_REQUEST} ` +
    'Answers like POST /posts: a `post_result` per post in the order given, with `scheduledFor` (and `slot`) on the accepted ones, 202 when any was accepted, 400 with the first reason when none was. ' +
    'Posts already scheduled can be moved in one call: the moves are applied in an order that never crosses a post still waiting, and held to the layout they end in, so shifting a run of posts does not collide with itself. A move that would end too close to a post whose own move was refused is rejected with `batch_conflict` and `dependsOn`. ' +
    'TikTok posts take the user\'s choices in `tiktokSettings`: on their entry, keyed by post id on the body, or one answer for the TikTok posts of one account.',
  scope: 'publish',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'SchedulePostsBody' } },
  responses: {
    '202': { description: 'At least one post was scheduled.', schema: { $ref: 'PostBatch' } },
  },
  codes: ['invalid_body', 'invalid_option', 'too_many_posts', 'idempotency_in_flight', 'idempotency_key_reused'],
  idempotent: true,
}

export const publishPosts: EndpointSpec = {
  method: 'POST',
  path: '/posts/publish',
  summary: 'Send several stored posts now; failed ones are retried.',
  description:
    `POST /posts/{postId}/publish for each post in \`postIds\`, at most 10. ${ONE_REQUEST} ` +
    'Answers like POST /posts: a `post_result` per post in the order asked, 202 when any was accepted, 400 with the first reason when none was. An id that is not a post on this account is rejected with `post_not_found`. ' +
    'Poll the accepted posts with GET /posts?ids=. TikTok posts take the user\'s choices in `tiktokSettings`, keyed by post id, or one answer for all of them when they are on one TikTok account.',
  scope: 'publish',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'PublishPostsBody' } },
  responses: {
    '202': { description: 'At least one post was queued.', schema: { $ref: 'PostBatch' } },
  },
  codes: ['invalid_body', 'invalid_option', 'too_many_posts', 'idempotency_in_flight', 'idempotency_key_reused'],
  idempotent: true,
}

export const unschedulePosts: EndpointSpec = {
  method: 'POST',
  path: '/posts/unschedule',
  summary: 'Move several scheduled posts back to draft; their queued publishes are cancelled.',
  description:
    `POST /posts/{postId}/unschedule for each post in \`postIds\`, at most 50. ${ONE_REQUEST} ` +
    'A post that is not scheduled is answered as it is, with `unscheduled: false`; a published one is a `post_error` with `post_already_published`. 200 when any post was answered; when none was, the first error with its status, and the rows still in `posts`.',
  scope: 'write',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'PostIdsBody' } },
  responses: {
    '200': { description: 'Each post, now a draft, or its error.', schema: { $ref: 'PostUnscheduleBatch' } },
  },
  codes: ['invalid_body', 'too_many_posts', 'post_not_found', 'post_already_published'],
  statuses: { post_not_found: 404, post_already_published: 409 },
}

export const updatePosts: EndpointSpec = {
  method: 'PATCH',
  path: '/posts',
  summary: 'Change several posts, each its own way.',
  description:
    `PATCH /posts/{postId} for each entry of \`updates\`, at most 50: \`{postId, ...}\` with the fields to change on that post. ${ONE_REQUEST} ` +
    'Each row of `posts` is the post as it now stands, or a `post_error` with the error PATCH /posts/{postId} would have answered (and the `post`, when the edit was saved and only its new time refused). 200 when any post was changed; when none was, the first error with its status, and the rows still in `posts`. ' +
    'Entries that move scheduled posts are applied in an order that never crosses a post still waiting, and held to the layout they end in; a move that would end too close to a post whose own entry was refused is a `batch_conflict` with `dependsOn`. A post may have one entry.',
  scope: 'write',
  scopeNote: 'An entry that moves a scheduled post to a new time, or changes a published post, also needs `publish`; without it that entry is refused on its own row.',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'UpdatePostsBody' } },
  responses: {
    '200': { description: 'Each post as changed, or its error.', schema: { $ref: 'PostUpdateBatch' } },
  },
  codes: ['invalid_body', 'too_many_posts', 'idempotency_in_flight', 'idempotency_key_reused'],
  idempotent: true,
}

export const deletePosts: EndpointSpec = {
  method: 'POST',
  path: '/posts/delete',
  summary: 'Cancel or remove several posts.',
  description:
    `DELETE /posts/{postId} for each post in \`postIds\`, at most 50. ${ONE_REQUEST} ` +
    'A POST, because a DELETE request\'s body is dropped by enough clients and proxies that the ids would not arrive. `deleteFromPlatform: true` also removes the live posts from their networks, for every post in the call. 200 when any post was deleted; when none was, the first error with its status, and the rows still in `posts`.',
  scope: 'write',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'DeletePostsBody' } },
  responses: {
    '200': { description: 'Each post deleted, or its error.', schema: { $ref: 'PostDeleteBatch' } },
  },
  codes: ['invalid_body', 'too_many_posts', 'post_not_found'],
  statuses: { post_not_found: 404 },
}

/** `src/app/api/v1/posts/media/route.ts` (#3181). */
export const setPostsMedia: EndpointSpec = {
  method: 'PUT',
  path: '/posts/media',
  summary: 'Set the media of several posts, each its own list.',
  description:
    `PUT /posts/{postId}/media for each entry of \`updates\`, at most 25: \`{postId, media}\`, and that post's media becomes exactly \`media\` (reordered, trimmed, or \`[]\` to clear it). ${ONE_REQUEST} ` +
    'Each row of `posts` is the post with its new media, or a `post_error` with the error PUT /posts/{postId}/media would have answered. 200 when any post was set; when none was, the first error with its status, and the rows still in `posts`. ' +
    'A post may have one entry. Sending the same lists twice changes nothing, so no Idempotency-Key is read.',
  scope: 'media',
  docs: '/docs/api/batch',
  body: { required: true, schema: { $ref: 'PostsMediaBody' } },
  responses: {
    '200': { description: 'Each post with its new media, or its error.', schema: { $ref: 'PostMediaBatch' } },
  },
  codes: ['invalid_body', 'too_many_posts', 'invalid_media', 'media_not_found', 'media_not_in_library', 'post_not_found', 'post_already_published', 'post_not_editable'],
  statuses: { post_not_found: 404, post_already_published: 409, post_not_editable: 409, media_not_found: 400 },
}
