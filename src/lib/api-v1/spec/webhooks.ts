import type { EndpointSpec } from './types'

/** `src/app/api/v1/webhooks/**`. Plain data only: see `types.ts`. */

const DOCS = '/docs/api/webhooks'
const ID = { name: 'webhookId', in: 'path', required: true, description: 'A webhook id from GET /webhooks.', schema: { type: 'string' } } as const

export const listWebhooks: EndpointSpec = {
  method: 'GET',
  path: '/webhooks',
  summary: "A workspace's webhook endpoints.",
  scope: 'read',
  docs: DOCS,
  params: [{ name: 'workspaceId', in: 'query', description: 'Required when you belong to several workspaces.', schema: { type: 'string' } }],
  responses: { '200': { description: 'The endpoints, oldest first.', schema: { $ref: 'WebhookList' } } },
  codes: ['workspace_required', 'workspace_not_found', 'role_forbidden'],
  statuses: { workspace_not_found: 404, role_forbidden: 403 },
}

export const createWebhook: EndpointSpec = {
  method: 'POST',
  path: '/webhooks',
  summary: 'Register an https URL to receive signed events. Answers the signing secret once.',
  description:
    'Deliveries are POSTs with Standard Webhooks headers (`webhook-id`, `webhook-timestamp`, `webhook-signature`). Failed deliveries are retried with backoff for about an hour; 20 undelivered events in a row disable the endpoint. At most 5 per workspace. Nothing is sent about YouTube posts or channels, which are not on this API.',
  scope: 'write',
  docs: DOCS,
  body: {
    required: true,
    schema: {
      type: 'object',
      required: ['url', 'events'],
      properties: {
        workspaceId: { type: 'string', description: 'Required when you belong to several workspaces.' },
        url: { type: 'string', format: 'uri', description: 'https, on the default port, resolving to a public address.' },
        events: {
          type: 'array',
          minItems: 1,
          items: { enum: ['post.scheduled', 'post.published', 'post.failed', 'account.needs_reconnect', 'account.disconnected', 'routine.due'] },
        },
        description: { type: 'string', maxLength: 200 },
      },
    },
  },
  responses: { '201': { description: 'Registered. `secret` is not shown again.', schema: { $ref: 'WebhookWithSecret' } } },
  codes: ['invalid_body', 'workspace_required', 'workspace_not_found', 'role_forbidden', 'invalid_webhook_url', 'invalid_events', 'invalid_description', 'webhook_limit', 'webhooks_requires_upgrade'],
  statuses: { workspace_not_found: 404, role_forbidden: 403, webhook_limit: 409, webhooks_requires_upgrade: 402 },
}

export const getWebhook: EndpointSpec = {
  method: 'GET',
  path: '/webhooks/{webhookId}',
  summary: 'One webhook endpoint, with its delivery health.',
  scope: 'read',
  docs: DOCS,
  params: [ID],
  responses: { '200': { description: 'The endpoint.', schema: { $ref: 'Webhook' } } },
  codes: ['webhook_not_found'],
}

export const updateWebhook: EndpointSpec = {
  method: 'PATCH',
  path: '/webhooks/{webhookId}',
  summary: 'Change the URL, events or description, or switch the endpoint off and on.',
  scope: 'write',
  docs: DOCS,
  params: [ID],
  body: {
    required: true,
    schema: {
      type: 'object',
      properties: {
        url: { type: 'string', format: 'uri' },
        events: { type: 'array', minItems: 1, items: { type: 'string' } },
        description: { type: ['string', 'null'], maxLength: 200 },
        status: { enum: ['active', 'disabled'], description: 'Back to `active` resets the failure count.' },
      },
    },
  },
  responses: { '200': { description: 'The endpoint as it is now.', schema: { $ref: 'Webhook' } } },
  codes: ['invalid_body', 'webhook_not_found', 'invalid_webhook_url', 'invalid_events', 'invalid_description', 'invalid_status'],
}

export const deleteWebhook: EndpointSpec = {
  method: 'DELETE',
  path: '/webhooks/{webhookId}',
  summary: 'Remove a webhook endpoint. Deliveries already queued are dropped.',
  scope: 'write',
  docs: DOCS,
  params: [ID],
  responses: { '200': { description: 'Deleted.', schema: { $ref: 'WebhookDeleted' } } },
  codes: ['webhook_not_found'],
}

export const testWebhook: EndpointSpec = {
  method: 'POST',
  path: '/webhooks/{webhookId}/test',
  summary: 'Send a signed `ping` event, even to a disabled endpoint.',
  scope: 'write',
  docs: DOCS,
  params: [ID],
  responses: { '202': { description: 'Queued. The outcome appears in the deliveries.', schema: { $ref: 'WebhookTest' } } },
  codes: ['webhook_not_found', 'webhooks_requires_upgrade'],
  statuses: { webhooks_requires_upgrade: 402 },
}

export const listWebhookDeliveries: EndpointSpec = {
  method: 'GET',
  path: '/webhooks/{webhookId}/deliveries',
  summary: 'The last 50 delivery attempts, newest first, kept 30 days.',
  scope: 'read',
  docs: DOCS,
  params: [ID],
  responses: { '200': { description: 'One row per attempt.', schema: { $ref: 'WebhookDeliveryList' } } },
  codes: ['webhook_not_found'],
}

export const rotateWebhookSecret: EndpointSpec = {
  method: 'POST',
  path: '/webhooks/{webhookId}/rotate-secret',
  summary: 'A new signing secret, shown once. The old one stops signing at once.',
  scope: 'write',
  docs: DOCS,
  params: [ID],
  responses: { '200': { description: 'The endpoint and its new `secret`.', schema: { $ref: 'WebhookWithSecret' } } },
  codes: ['webhook_not_found'],
}
