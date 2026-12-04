import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/route.ts`. Plain data only: see `types.ts`. */

export const createPost: EndpointSpec = {
  method: 'POST',
  path: '/posts',
  summary: 'Create posts, now, scheduled, or as drafts: one per account, or one per entry in `posts`.',
  description:
    'Answers 202 with a per-target array: a target fails alone. Nothing publishes synchronously; poll GET /posts/{postId}. ' +
    'Send `accounts` (one copy fanned out, `options` keyed by platform) or `posts` (one entry per post, each with its own ' +
    'text, hashtags, userTags, media and options; an account named twice is two variants), never both. Every platform is ' +
    'accepted. A TikTok post takes the user\'s choices for it in its `posts[]` entry\'s `options` (the `TikTokSettings` shape); one to go out without them is rejected with `tiktok_choices_needed` and the `tiktokChoices` to ask.',
  scope: 'publish',
  scopeNote: '`write` is enough when `draft` is true.',
  docs: '/docs/api/create-post',
  idempotent: true,
  body: {
    required: true,
    schema: {
      type: 'object',
      properties: {
        accounts: {
          type: 'array',
          items: { type: 'string' },
          minItems: 1,
          maxItems: 25,
          description: 'Account ids from GET /accounts. Required unless `posts` is sent.',
        },
        text: { type: 'string' },
        texts: { type: 'object', additionalProperties: { type: 'string' }, description: 'Per-account copy, keyed by account id.' },
        media: { type: 'array', items: { type: 'string' }, description: 'Library media ids (POST /media, GET /media) or Antwork-hosted media URLs.' },
        options: {
          type: 'object',
          description:
            'Per-platform settings keyed by platform, as the composer offers them (`youtube.privacyStatus`, `pinterest.boardId`, ...). ' +
            '`instagram.collaborators`: up to 3 Instagram usernames invited as co-authors of a feed post, Reel or carousel (never a story; ' +
            'more than 3, a name that is not a username, or a story is `invalid_option`); each invited account has to accept on Instagram. ' +
            '`instagram.aiGenerated`: `true` labels the post AI-generated, so Instagram shows its AI info label (off by default). ' +
            'A `tiktok` key is refused: TikTok settings are chosen per post, in `posts[].options`.',
        },
        posts: {
          type: 'array',
          minItems: 1,
          maxItems: 25,
          description: 'Instead of `accounts`, `text`, `texts`, `media` and `options`: one entry per post.',
          items: { $ref: 'PostEntry' },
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
    'media_not_found',
    'invalid_body',
    'accounts_required',
    'too_many_accounts',
    'invalid_text',
    'invalid_texts',
    'invalid_hashtags',
    'invalid_user_tags',
    'invalid_media',
    'media_not_hosted',
    'media_not_in_library',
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
  description:
    'Unfiltered and campaign lists are ordered by createdAt, workspace and account lists by scheduledFor, `updatedSince` lists by updatedAt, newest first. Only filter combinations an index answers are served; any other is invalid_filter.',
  params: [
    { name: 'status', in: 'query', description: 'Only posts in this status.', schema: { type: 'string', enum: ['draft', 'scheduled', 'published', 'failed', 'pending_approval', 'waiting_in_app'] } },
    { name: 'workspaceId', in: 'query', description: "Only this workspace's posts.", schema: { type: 'string' } },
    { name: 'accountId', in: 'query', description: "Only this account's posts. Needs `status`.", schema: { type: 'string' } },
    { name: 'campaignId', in: 'query', description: "Only this campaign's posts.", schema: { type: 'string' } },
    { name: 'from', in: 'query', description: 'Scheduled at or after. Needs `workspaceId` or `accountId`.', schema: { type: 'string', format: 'date-time' } },
    { name: 'to', in: 'query', description: 'Scheduled at or before. Needs `workspaceId` or `accountId`.', schema: { type: 'string', format: 'date-time' } },
    {
      name: 'updatedSince',
      in: 'query',
      description:
        'Changed at or after: the polling feed for triggers (`status=published&updatedSince=<last poll>`). Needs `status`; combines only with `workspaceId`. Dedupe on post id, since an edited post reappears.',
      schema: { type: 'string', format: 'date-time' },
    },
    { name: 'limit', in: 'query', description: 'Page size, 1 to 100.', schema: { type: 'integer', minimum: 1, maximum: 100, default: 25 } },
    { name: 'cursor', in: 'query', description: '`nextCursor` from the previous page.', schema: { type: 'string' } },
    {
      name: 'attention',
      in: 'query',
      description:
        '`true` answers `PostAttention` instead: what needs a person in one call (failed in the last three days with `advice`, will fail because the account needs reconnecting, pending approval, drafts with `stale` and `mediaRequired`, upcoming), `limit` per bucket (1 to 10, default 5) with `attentionCounts`. Takes `workspaceId` (required with more than one workspace) and `limit` only.',
      schema: { type: 'boolean' },
    },
    {
      name: 'ids',
      in: 'query',
      description:
        'Post ids separated by commas, at most 25: those posts, each as GET /posts/{postId} answers it (`PostDetail`), in the order asked, with `notFound` listing the ids that are not posts on this account. One request against the rate limit: the way to poll a batch. Combines with no other parameter.',
      schema: { type: 'string' },
    },
  ],
  responses: {
    '200': {
      description: 'One page of posts; with `ids` those posts in full; or with `attention=true` the attention buckets.',
      schema: { oneOf: [{ $ref: 'PostList' }, { $ref: 'PostsByIds' }, { $ref: 'PostAttention' }] },
    },
  },
  codes: ['invalid_status', 'invalid_limit', 'invalid_cursor', 'invalid_filter', 'too_many_posts', 'workspace_required', 'workspace_not_found', 'account_not_found'],
  statuses: { workspace_not_found: 404, account_not_found: 404 },
}
