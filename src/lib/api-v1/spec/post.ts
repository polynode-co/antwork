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

export const updatePost: EndpointSpec = {
  method: 'PATCH',
  path: '/posts/{postId}',
  summary: 'Change a draft, scheduled or failed post: text, hashtags, account, settings, time.',
  description:
    'Text and hashtags are set (media and tags stay); `options` are merged one key at a time, `null` removes a key and `options: null` removes them all. `scheduledFor` on a scheduled post reschedules it; on a draft it only proposes a time. Nothing is written when an argument or a platform rule refuses; when the plan or the account has no room at the new time, the edit is saved, the old time kept, and the answer carries `post`.',
  scope: 'write',
  scopeNote: 'Moving a scheduled post to a new time also needs `publish`.',
  docs: '/docs/api/update-post',
  params: [postId],
  body: { required: true, schema: { $ref: 'PostUpdate' } },
  responses: {
    '200': { description: 'The post as saved.', schema: { $ref: 'PostDetail' } },
  },
  codes: [
    'invalid_body',
    'invalid_text',
    'invalid_hashtags',
    'invalid_option',
    'invalid_status',
    'invalid_scheduled_for',
    'scheduled_for_in_past',
    'scheduled_for_too_far',
    'post_not_found',
    'post_already_published',
    'post_not_editable',
    'account_unresolved',
    'tiktok_settings_need_the_creator',
    'unknown_pinterest_board',
    'unknown_slack_channel',
    'pinterest_board_create_failed',
    'text_too_long',
    'text_empty',
    'media_required',
    'unsupported_media',
    'video_too_long',
    'video_unsupported',
    'media_too_large',
    'image_aspect_ratio',
    'too_many_mentions',
    'too_many_cashtags',
    'tiktok_privacy_required',
    'pinterest_board_required',
    'slack_channel_required',
    'token_invalid',
    'account_pending_payment',
    'quota_exceeded',
    'daily_cap_reached',
    'schedule_queue_full',
    'account_limit_reached',
    'duplicate_post',
    'posting_too_close',
    'x_link_requires_paid',
    'schedule_failed',
    'idempotency_in_flight',
    'idempotency_key_reused',
  ],
  statuses: {
    post_already_published: 409,
    post_not_editable: 409,
    token_invalid: 409,
    account_pending_payment: 409,
    quota_exceeded: 409,
    daily_cap_reached: 409,
    schedule_queue_full: 409,
    account_limit_reached: 409,
    duplicate_post: 409,
    posting_too_close: 409,
    x_link_requires_paid: 403,
    schedule_failed: 500,
  },
  idempotent: true,
}
