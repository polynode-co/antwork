import type { Timestamp } from 'firebase-admin/firestore';

/**
 * Outbound webhooks: a workspace registers an HTTPS URL and Antwork POSTs a
 * signed event to it when a post or an account changes state.
 *
 * Shape of the system (see `emit.ts`, `deliver.ts`):
 *   lifecycle choke point → `emitWebhookEvent` → one Cloud Task per endpoint
 *   on the webhooks queue → `/api/internal/webhooks/deliver` → `ssrfSafePost`.
 *
 * Nothing is ever sent inline from the code that publishes: a slow or dead
 * receiver costs a task on its own queue, never a publish.
 */

export const WEBHOOK_ENDPOINTS_COLLECTION = 'webhook_endpoints';
export const WEBHOOK_DELIVERIES_COLLECTION = 'webhook_deliveries';

export const WEBHOOK_EVENT_TYPES = [
  'post.scheduled',
  'post.published',
  'post.failed',
  'account.needs_reconnect',
  'account.disconnected',
  'routine.due',
] as const;
export type WebhookEventType = (typeof WEBHOOK_EVENT_TYPES)[number];

/** `ping` is sent only by "send test", never subscribed to. */
export type DeliverableEventType = WebhookEventType | 'ping';

export function isWebhookEventType(value: unknown): value is WebhookEventType {
  return typeof value === 'string' && (WEBHOOK_EVENT_TYPES as readonly string[]).includes(value);
}

/** Endpoints a workspace may register. */
export const MAX_ENDPOINTS_PER_WORKSPACE = 5;

/** Must match `max_attempts` of the webhooks queue in `terraform/app/cloud_tasks.tf`. */
export const MAX_DELIVERY_ATTEMPTS = 8;

/** Events in a row that ended undelivered before the endpoint is switched off. */
export const DISABLE_AFTER_CONSECUTIVE_FAILURES = 20;

/** How long a delivery row is kept (Firestore TTL on `expireAt`). */
export const DELIVERY_RETENTION_DAYS = 30;

export interface WebhookEndpointDoc {
  ownerId: string;
  workspaceId: string;
  url: string;
  events: WebhookEventType[];
  description?: string | null;
  /** AES-GCM sealed `whsec_…` (`secret.ts`); a signing key cannot be stored as a hash. */
  secretSealed: string;
  status: 'active' | 'disabled';
  disabledReason?: 'consecutive_failures' | 'user' | null;
  createdVia: 'web' | 'api';
  createdAt: Timestamp;
  updatedAt: Timestamp;
  /** Events in a row that ended undelivered; reset by any success. */
  consecutiveFailures: number;
  lastDeliveryAt?: Timestamp | null;
  lastStatus?: number | null;
}

/** What is POSTed: the Standard Webhooks envelope. */
export interface WebhookEvent {
  /** `evt_…`, stable across retries: receivers dedupe on it (`webhook-id`). */
  id: string;
  type: DeliverableEventType;
  createdAt: string;
  workspaceId: string;
  data: Record<string, unknown>;
}

/** The Cloud Task body for one delivery to one endpoint. */
export interface DeliveryTask {
  endpointId: string;
  event: WebhookEvent;
}
