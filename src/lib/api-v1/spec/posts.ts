import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/route.ts`. Plain data only: see `types.ts`. */

export const createPost: EndpointSpec = {
  method: 'POST',
  path: '/posts',
  summary: 'Create one post per target account, now, scheduled, or as a draft.',
  description:
    'Answers 202 with a per-target array: a target fails alone. Nothing publishes synchronously; poll GET /posts/{postId}. ' +
    'Every platform is accepted; TikTok settings are the account owner\'s to choose in Antwork, so a TikTok post publishes ' +
    'only once they do.',
  scope: 'publish',
  scopeNote: '`write` is enough when `draft` is true.',
  docs: '/docs/api/create-post',
  idempotent: true,
  body: {
    required: true,
    schema: {
      type: 'object',
      required: ['accounts'],
      properties: {
        accounts: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 25, description: 'Account ids from GET /accounts.' },
        text: { type: 'string' },
        texts: { type: 'object', additionalProperties: { type: 'string' }, description: 'Per-account copy, keyed by account id.' },
        media: { type: 'array', items: { type: 'string' }, description: 'Antwork-hosted media URLs.' },
        options: {
          type: 'object',
          description:
            'Per-platform settings keyed by platform, as the composer offers them (`youtube.privacyStatus`, `pinterest.boardId`, ...). Any `tiktok` key is refused.',
        },
        draft: { type: 'boolean' },
        scheduledFor: { type: 'string', format: 'date-time', description: 'Omit to publish now.' },
        workspaceId: { type: 'string', description: 'Required when the account has more than one workspace.' },
        campaignId: { type: 'string' },
      },
    },
  },
  responses: {
    '202': { description: 'At least one target was accepted.', schema: { $ref: 'PostBatch' } },
  },
  codes: [
    'invalid_body',
    'accounts_required',
    'too_many_accounts',
    'invalid_text',
    'invalid_texts',
    'invalid_media',
    'media_not_hosted',
    'invalid_scheduled_for',
    'scheduled_for_in_past',
    'scheduled_for_too_far',
    'workspace_required',
    'workspace_not_found',
    'invalid_option',
    'tiktok_settings_need_the_creator',
    'account_unresolved',
    'no_targets_accepted',
    'idempotency_in_flight',
    'idempotency_key_reused',
  ],
}

export const listPosts: EndpointSpec = {
  method: 'GET',
  path: '/posts',
  summary: 'Every post on the account, newest first.',
  scope: 'read',
  docs: '/docs/api/list-posts',
  params: [
    { name: 'status', in: 'query', description: 'Only posts in this status.', schema: { type: 'string', enum: ['draft', 'scheduled', 'published', 'failed'] } },
    { name: 'limit', in: 'query', description: 'Page size, 1 to 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
  ],
  responses: {
    '200': { description: 'One page of posts.', schema: { $ref: 'PostList' } },
  },
  codes: ['invalid_status', 'invalid_limit', 'invalid_cursor'],
}
