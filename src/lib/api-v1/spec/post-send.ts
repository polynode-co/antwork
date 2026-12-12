import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/{publish,schedule,unschedule}/route.ts`. Plain data only: see `types.ts`. */

const postId = { name: 'postId', in: 'path', required: true, description: 'A post id.', schema: { type: 'string' } } as const

/** Why a post is not sent: a platform rule (400) or no room on the plan or the account (409). */
const SEND_CODES = [
  'post_not_found',
  'post_already_published',
  'account_unresolved',
  'text_too_long',
  'text_empty',
  'media_required',
  'unsupported_media',
  'video_too_long',
  'video_too_short',
  'video_unsupported',
  'media_too_large',
  'image_aspect_ratio',
  'invalid_thread',
  'too_many_mentions',
  'too_many_cashtags',
  'invalid_option',
  'tiktok_choices_needed',
  'tiktok_creator_unavailable',
  'tiktok_privacy_required',
  'pinterest_board_required',
  'slack_channel_required',
  'instagram_tag_unavailable',
  'pinterest_link_blocked',
  'token_invalid',
  'account_pending_payment',
  'quota_exceeded',
  'daily_cap_reached',
  'schedule_queue_full',
  'account_limit_reached',
  'duplicate_post',
  'posting_too_close',
  'x_link_requires_paid',
  'x_fair_use_reached',
  'x_link_credits_needed',
  'youtube_not_available_via_api',
  'idempotency_in_flight',
  'idempotency_key_reused',
] as const

const SEND_STATUSES = {
  youtube_not_available_via_api: 403,
  post_already_published: 409,
  token_invalid: 409,
  account_pending_payment: 409,
  quota_exceeded: 409,
  daily_cap_reached: 409,
  schedule_queue_full: 409,
  account_limit_reached: 409,
  duplicate_post: 409,
  posting_too_close: 409,
  x_link_requires_paid: 403,
  x_fair_use_reached: 409,
  x_link_credits_needed: 409,
}

export const publishPost: EndpointSpec = {
  method: 'POST',
  path: '/posts/{postId}/publish',
  summary: 'Send a stored post now; a failed post is retried.',
  description:
    'Commits the post with a delivery time of now and queues it. Answers 202 at once; poll GET /posts/{postId} for the outcome. In a workspace that requires approval the post is held as `status: "pending_approval"` instead, and goes out once a person approves it in the Antwork app. A failed post is requeued instead (`retried: true`), unless it met its YouTube channel\'s daily upload limit less than 24 hours ago: that is refused with `youtube_upload_limit` and `earliestScheduledFor`, the time to schedule it for instead. The checks and refusals are those of POST /posts. A TikTok post takes the user\'s choices for it in `tiktokSettings`; without them it is refused with `tiktok_choices_needed`, whose `tiktokChoices` lists what to ask.',
  scope: 'publish',
  docs: '/docs/api/send-post',
  params: [postId],
  body: { required: false, schema: { $ref: 'PublishBody' } },
  responses: {
    '202': { description: 'Queued.', schema: { $ref: 'PostSent' } },
  },
  // `youtube_upload_limit`: only a publish retries a failed post.
  codes: [...SEND_CODES, 'youtube_upload_limit'],
  statuses: { ...SEND_STATUSES, youtube_upload_limit: 409 },
  idempotent: true,
}

export const schedulePost: EndpointSpec = {
  method: 'POST',
  path: '/posts/{postId}/schedule',
  summary: 'Schedule a stored post, or move a scheduled one.',
  description:
    'The same checks as a publish, then the post is committed for `scheduledFor`. Answers 202; poll GET /posts/{postId}. In a workspace that requires approval the post is held as `status: "pending_approval"` until a person approves it in the Antwork app.',
  scope: 'publish',
  docs: '/docs/api/send-post',
  params: [postId],
  body: { required: true, schema: { $ref: 'ScheduleBody' } },
  responses: {
    '202': { description: 'Scheduled.', schema: { $ref: 'PostSent' } },
  },
  codes: ['invalid_body', 'invalid_scheduled_for', 'scheduled_for_in_past', 'scheduled_for_too_far', 'no_posting_slots', 'no_free_slot', ...SEND_CODES],
  statuses: { ...SEND_STATUSES, no_posting_slots: 409, no_free_slot: 409 },
  idempotent: true,
}

export const unschedulePost: EndpointSpec = {
  method: 'POST',
  path: '/posts/{postId}/unschedule',
  summary: 'Move a scheduled post back to draft; its queued publish is cancelled.',
  description: 'A post that is not scheduled is answered as it is, with `unscheduled: false`.',
  scope: 'write',
  docs: '/docs/api/send-post',
  params: [postId],
  responses: {
    '200': { description: 'The post, now a draft.', schema: { $ref: 'PostUnscheduled' } },
  },
  codes: ['post_not_found', 'post_already_published'],
  statuses: { post_already_published: 409 },
}
