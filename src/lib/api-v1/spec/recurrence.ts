import type { EndpointSpec } from './types'

/** `src/app/api/v1/posts/[postId]/recurrence` and `src/app/api/v1/recurrences/**`. Plain data only: see `types.ts`. */

const DOCS = '/docs/api/update-post'
const POST_ID = { name: 'postId', in: 'path', required: true, description: 'A post id.', schema: { type: 'string' } } as const

const SET_CODES = [
  'invalid_body',
  'post_not_found',
  'recurrence_not_found',
  'invalid_recurrence',
  'recurring_requires_upgrade',
  'recurrence_unsupported_platform',
  'post_not_bound',
  'repeat_needs_scheduled_post',
] as const

const SET_STATUSES = {
  post_not_found: 404,
  recurrence_not_found: 404,
  recurring_requires_upgrade: 402,
  recurrence_unsupported_platform: 409,
  post_not_bound: 409,
  repeat_needs_scheduled_post: 409,
}

export const getPostRecurrence: EndpointSpec = {
  method: 'GET',
  path: '/posts/{postId}/recurrence',
  summary: "A post's repeat or evergreen setting.",
  scope: 'read',
  docs: DOCS,
  params: [POST_ID],
  responses: { '200': { description: 'The recurrence.', schema: { $ref: 'Recurrence' } } },
  codes: ['post_not_found', 'recurrence_not_found'],
  statuses: { post_not_found: 404, recurrence_not_found: 404 },
}

export const setPostRecurrence: EndpointSpec = {
  method: 'PUT',
  path: '/posts/{postId}/recurrence',
  summary: 'Make a post repeat, or put it in its account\'s evergreen queue.',
  description:
    '`repeat` ({every, unit: "day" | "week", until?, count?}) makes the post again on that rhythm, from its own time; only a scheduled or published post can repeat. `evergreen: true` re-sends it into the account\'s empty posting slots, least recently sent first, at `evergreenPerWeek` (default 3, shared by the account\'s evergreen posts). `variants` are alternate texts rotated per post. `repeat: null` or `evergreen: false` stops it. Each post made is a normal post with every check a scheduled one gets: one the plan, the account\'s cap or the duplicate rule refuses is skipped with its reason in `lastSkip`, and the rhythm carries on. Not on TikTok, which has the user confirm every post. Paid plans only.',
  scope: 'publish',
  docs: DOCS,
  params: [POST_ID],
  body: {
    required: true,
    schema: {
      type: 'object',
      properties: {
        repeat: { oneOf: [{ $ref: 'RepeatRule' }, { type: 'null' }] },
        evergreen: { type: 'boolean' },
        evergreenPerWeek: { type: 'integer', minimum: 1, maximum: 21 },
        variants: { type: 'array', maxItems: 10, items: { type: 'string' } },
      },
    },
  },
  responses: {
    '200': { description: 'The recurrence as it is now, or `recurrence_deleted` when this stopped it.', schema: { $ref: 'Recurrence' } },
  },
  codes: SET_CODES,
  statuses: SET_STATUSES,
}

export const deletePostRecurrence: EndpointSpec = {
  method: 'DELETE',
  path: '/posts/{postId}/recurrence',
  summary: 'Stop a repeat or take the post out of the evergreen queue. Posts already made stay scheduled.',
  scope: 'publish',
  docs: DOCS,
  params: [POST_ID],
  responses: { '200': { description: 'Stopped.', schema: { $ref: 'RecurrenceDeleted' } } },
  codes: ['recurrence_not_found'],
  statuses: { recurrence_not_found: 404 },
}

export const listRecurrences: EndpointSpec = {
  method: 'GET',
  path: '/recurrences',
  summary: "A workspace's repeating and evergreen posts.",
  scope: 'read',
  docs: DOCS,
  params: [{ name: 'workspaceId', in: 'query', description: 'Required when you belong to several workspaces.', schema: { type: 'string' } }],
  responses: { '200': { description: 'Active first, then paused, then ended.', schema: { $ref: 'RecurrenceList' } } },
  codes: ['workspace_required', 'workspace_not_found'],
  statuses: { workspace_not_found: 404 },
}

export const updateRecurrence: EndpointSpec = {
  method: 'PATCH',
  path: '/recurrences/{recurrenceId}',
  summary: 'Pause or resume a repeat or evergreen post.',
  scope: 'publish',
  docs: DOCS,
  params: [{ name: 'recurrenceId', in: 'path', required: true, description: 'A recurrence id (its source post\'s id).', schema: { type: 'string' } }],
  body: { required: true, schema: { type: 'object', required: ['status'], properties: { status: { enum: ['active', 'paused'] } } } },
  responses: { '200': { description: 'The recurrence as it is now.', schema: { $ref: 'Recurrence' } } },
  codes: ['invalid_body', 'recurrence_not_found', 'recurring_requires_upgrade'],
  statuses: { recurrence_not_found: 404, recurring_requires_upgrade: 402 },
}
