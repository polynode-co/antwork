import type { EndpointSpec } from './types'

/** `src/app/api/v1/campaigns/[campaignId]/{publish,schedule}/route.ts`. Plain data only: see `types.ts`. */

const campaignId = {
  name: 'campaignId',
  in: 'path',
  required: true,
  description: 'A campaign id, as POST /posts returns it.',
  schema: { type: 'string' },
} as const

const BATCH_DESCRIPTION =
  'Each post of the campaign on its own: one refused post does not hold the others back. At most 10 posts. ' +
  'Answers like POST /posts: a `post_result` per post, 202 when any was accepted, 400 with the first reason when none was. Poll each post with GET /posts/{postId}. ' +
  'TikTok posts take the user\'s choices in `tiktokSettings`, keyed by post id, or one answer for all of them when they are on one TikTok account; one without them is rejected with `tiktok_choices_needed` and its `tiktokChoices`.'

export const publishCampaign: EndpointSpec = {
  method: 'POST',
  path: '/campaigns/{campaignId}/publish',
  summary: 'Send every post of a campaign now; failed ones are retried.',
  description: BATCH_DESCRIPTION,
  scope: 'publish',
  docs: '/docs/api/send-post',
  params: [campaignId],
  body: { required: false, schema: { $ref: 'CampaignPublishBody' } },
  responses: {
    '202': { description: 'At least one post was queued.', schema: { $ref: 'PostBatch' } },
  },
  codes: ['invalid_option', 'campaign_not_found', 'too_many_posts', 'idempotency_in_flight', 'idempotency_key_reused'],
  idempotent: true,
}

export const scheduleCampaign: EndpointSpec = {
  method: 'POST',
  path: '/campaigns/{campaignId}/schedule',
  summary: 'Schedule every post of a campaign at one time.',
  description: BATCH_DESCRIPTION,
  scope: 'publish',
  docs: '/docs/api/send-post',
  params: [campaignId],
  body: { required: true, schema: { $ref: 'CampaignScheduleBody' } },
  responses: {
    '202': { description: 'At least one post was scheduled.', schema: { $ref: 'PostBatch' } },
  },
  codes: [
    'invalid_body',
    'invalid_option',
    'invalid_scheduled_for',
    'scheduled_for_in_past',
    'scheduled_for_too_far',
    'campaign_not_found',
    'too_many_posts',
    'idempotency_in_flight',
    'idempotency_key_reused',
  ],
  idempotent: true,
}
