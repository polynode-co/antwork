import type { JsonSchema } from './types'

/**
 * Response bodies more than one endpoint returns, as OpenAPI components.
 *
 * Each mirrors a builder in `src/lib/api-v1/serialize.ts` field by field; a
 * field added there is added here in the same change. Plain data, no imports
 * of values: see `types.ts`.
 */

const isoDate = { type: ['string', 'null'], format: 'date-time' } as const

export const schemas: { [name: string]: JsonSchema } = {
  Error: {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['type', 'code', 'message'],
        properties: {
          type: {
            type: 'string',
            enum: ['authentication_error', 'permission_error', 'invalid_request_error', 'rate_limit_error', 'api_error'],
          },
          code: { type: 'string', description: 'Stable identifier to branch on. See /docs/api/errors.' },
          message: { type: 'string', description: 'For a human reading a log; may change.' },
          param: { type: 'string', description: 'The offending field, when one can be named.' },
        },
      },
    },
  },
  Post: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'status', 'text', 'mediaUrls'],
    properties: {
      object: { const: 'post' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      accountId: { type: ['string', 'null'] },
      platform: { type: ['string', 'null'] },
      campaignId: { type: ['string', 'null'] },
      status: { type: 'string', enum: ['draft', 'scheduled', 'published', 'failed'] },
      text: { type: 'string' },
      mediaUrls: { type: 'array', items: { type: 'string' } },
      scheduledFor: isoDate,
      publishedAt: isoDate,
      publishedUrl: { type: ['string', 'null'] },
      platformPostId: { type: ['string', 'null'] },
      error: {
        type: ['object', 'null'],
        properties: { message: { type: 'string' }, advice: { type: ['string', 'null'] } },
      },
      createdAt: isoDate,
      updatedAt: isoDate,
    },
  },
  PostList: {
    type: 'object',
    required: ['object', 'posts', 'nextCursor'],
    properties: {
      object: { const: 'list' },
      posts: { type: 'array', items: { $ref: 'Post' } },
      nextCursor: { type: ['string', 'null'], description: 'Pass as `cursor` for the next page; null on the last.' },
    },
  },
  PostEntry: {
    type: 'object',
    required: ['accountId'],
    properties: {
      accountId: { type: 'string', description: 'An account id from GET /accounts. Named twice, two variants.' },
      text: { type: 'string' },
      hashtags: { type: 'array', items: { type: 'string' }, description: 'Added to the text where the platform publishes them.' },
      userTags: {
        type: 'array',
        items: { type: 'object' },
        description: 'LinkedIn company Pages (`{company}`) or Instagram people (`{type: "photo_tag", username, x, y}`).',
      },
      media: { type: 'array', items: { type: 'string' }, description: "Files in this workspace's media library." },
      options: { type: 'object', description: "This post's platform settings, unkeyed (`{privacyStatus: 'unlisted'}`)." },
    },
  },
  PostReadiness: {
    type: 'object',
    required: ['characterCount', 'characterLimit', 'overLimit', 'mediaRequired', 'settingsRequired', 'publishBlocker'],
    properties: {
      characterCount: { type: 'integer' },
      characterLimit: { type: ['integer', 'null'] },
      overLimit: { type: 'boolean' },
      mediaRequired: { type: 'boolean' },
      settingsRequired: { type: 'boolean', description: 'A setting only the account owner picks (TikTok audience) is unset.' },
      publishBlocker: { type: ['string', 'null'], description: 'The rejection reason a publish would get now, or null.' },
    },
  },
  PostResult: {
    type: 'object',
    required: ['object', 'id', 'accountId', 'platform', 'status', 'reason', 'message', 'readiness', 'editUrl', 'settingsUrl'],
    properties: {
      object: { const: 'post_result' },
      id: { type: ['string', 'null'], description: 'Null when the target was rejected before anything was written.' },
      accountId: { type: ['string', 'null'] },
      platform: { type: ['string', 'null'] },
      status: { type: 'string', enum: ['accepted', 'rejected', 'failed'] },
      reason: { type: ['string', 'null'], description: 'A rejection reason from /docs/api/errors.' },
      message: { type: ['string', 'null'] },
      readiness: {
        oneOf: [{ $ref: 'PostReadiness' }, { type: 'null' }],
        description: 'What the post still needs before it can publish. Null when nothing was written.',
      },
      editUrl: { type: ['string', 'null'], description: 'The post in the Antwork composer.' },
      settingsUrl: { type: ['string', 'null'], description: 'The post in the composer with its settings open.' },
    },
  },
  PostBatch: {
    type: 'object',
    required: ['object', 'campaignId', 'posts'],
    properties: {
      object: { const: 'post_batch' },
      campaignId: { type: ['string', 'null'] },
      posts: { type: 'array', items: { $ref: 'PostResult' } },
    },
  },
  PostDeleted: {
    type: 'object',
    required: ['object', 'id', 'softDeleted'],
    properties: {
      object: { const: 'post_deleted' },
      id: { type: 'string' },
      softDeleted: { type: 'boolean' },
      platformDeletionQueuedFor: { type: 'array', items: { type: 'string' } },
      platformDeletionUnsupported: { type: 'array', items: { type: 'string' } },
    },
  },
  Account: {
    type: 'object',
    required: ['object', 'id', 'workspaceId', 'platform', 'name', 'active', 'tokenHealth'],
    properties: {
      object: { const: 'account' },
      id: { type: 'string' },
      workspaceId: { type: 'string' },
      platform: { type: 'string' },
      name: { type: 'string' },
      handle: { type: ['string', 'null'] },
      accountType: { type: ['string', 'null'] },
      active: { type: 'boolean' },
      tokenHealth: { type: 'string' },
      connectedAt: isoDate,
    },
  },
  AccountList: {
    type: 'object',
    required: ['object', 'accounts'],
    properties: {
      object: { const: 'list' },
      accounts: { type: 'array', items: { $ref: 'Account' } },
    },
  },
}
