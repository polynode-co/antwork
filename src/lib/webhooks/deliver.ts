import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { ssrfSafePost, SsrfError } from '@/lib/ssrf-safe-fetch';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { isYouTubePlatform } from '@/lib/api-v1/youtube-off-api';
import { openWebhookSecret } from './secret';
import { webhookHeaders } from './sign';
import { forgetWebhookEndpoints } from './emit';
import {
  DELIVERY_RETENTION_DAYS,
  DISABLE_AFTER_CONSECUTIVE_FAILURES,
  MAX_DELIVERY_ATTEMPTS,
  WEBHOOK_DELIVERIES_COLLECTION,
  WEBHOOK_ENDPOINTS_COLLECTION,
  type DeliveryTask,
  type WebhookEndpointDoc,
} from './types';

/**
 * One attempt to deliver one event to one endpoint. The Cloud Task's retries
 * are the retry loop: `retry: true` makes the route answer 5xx so Cloud Tasks
 * tries again on its backoff, with the same event id and body.
 *
 * | answer                        | means                       | retry |
 * |-------------------------------|-----------------------------|-------|
 * | 2xx                           | delivered                   | no    |
 * | 408, 429, 5xx, network, timeout | receiver struggling       | yes, until MAX_DELIVERY_ATTEMPTS |
 * | other 3xx/4xx                 | receiver refuses it         | no    |
 * | refused URL (SsrfError)       | the URL is not allowed      | no    |
 *
 * An event that ends undelivered counts against the endpoint; at
 * DISABLE_AFTER_CONSECUTIVE_FAILURES in a row it is switched off. A success
 * resets the count.
 */

export interface DeliveryResult {
  /** Whether the route should answer non-2xx so Cloud Tasks retries. */
  retry: boolean;
  outcome: 'delivered' | 'failed' | 'skipped';
}

const TIMEOUT_MS = 10_000;

function retryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** The platform of the post or account an event carries, if it carries one. */
function eventPlatform(data: Record<string, unknown> | undefined): unknown {
  const subject = (data?.post ?? data?.account) as { platform?: unknown } | undefined;
  return subject?.platform;
}

/** `attempt` is 1-based: Cloud Tasks' `X-CloudTasks-TaskRetryCount` + 1. */
export async function deliverWebhook(task: DeliveryTask, attempt: number): Promise<DeliveryResult> {
  // `emit.ts` queues none of these; this stops one queued earlier, or its retry.
  if (isYouTubePlatform(eventPlatform(task.event.data))) return { retry: false, outcome: 'skipped' };
  const db = getAdminDb();
  const ref = db.collection(WEBHOOK_ENDPOINTS_COLLECTION).doc(task.endpointId);
  const snap = await ref.get();
  if (!snap.exists) return { retry: false, outcome: 'skipped' };
  const endpoint = snap.data() as WebhookEndpointDoc;
  // `ping` is a test the user asked for, so it goes even to a disabled endpoint.
  if (endpoint.status !== 'active' && task.event.type !== 'ping') return { retry: false, outcome: 'skipped' };

  const secret = openWebhookSecret(endpoint.secretSealed);
  if (!secret) {
    // Ours, not the receiver's: the sealing key changed or is missing.
    log.error('webhook secret unavailable', { event: 'webhook_delivery', scope: 'webhooks.deliver', endpointId: task.endpointId });
    return { retry: false, outcome: 'failed' };
  }

  const body = JSON.stringify(task.event);
  const started = Date.now();
  let status: number | null = null;
  let error: string | null = null;
  let retryable = false;
  try {
    const res = await ssrfSafePost(endpoint.url, body, {
      headers: webhookHeaders(secret, task.event.id, Math.floor(Date.now() / 1000), body),
      timeoutMs: TIMEOUT_MS,
      maxBytes: 2048,
    });
    status = res.status;
    if (status < 200 || status >= 300) {
      error = `HTTP ${status}`;
      retryable = retryableStatus(status);
    }
  } catch (err) {
    // error-reporting: log-only — the receiver's network or our URL guard, not
    // our code: recorded on the delivery row and in the log line below.
    error = err instanceof Error ? err.message : String(err);
    retryable = !(err instanceof SsrfError);
  }
  const latencyMs = Date.now() - started;
  const ok = error === null;
  // A ping is never retried (see below), so its first attempt is its last.
  const final = ok || !retryable || attempt >= MAX_DELIVERY_ATTEMPTS || task.event.type === 'ping';

  log.info('webhook delivery', {
    event: 'webhook_delivery',
    endpointId: task.endpointId,
    workspaceId: endpoint.workspaceId,
    type: task.event.type,
    eventId: task.event.id,
    attempt,
    ok,
    final,
    status,
    latencyMs,
    error,
  });

  const now = Timestamp.now();
  await db.collection(WEBHOOK_DELIVERIES_COLLECTION).add({
    endpointId: task.endpointId,
    workspaceId: endpoint.workspaceId,
    eventId: task.event.id,
    type: task.event.type,
    attempt,
    ok,
    final,
    status,
    latencyMs,
    error,
    createdAt: now,
    expireAt: Timestamp.fromMillis(now.toMillis() + DELIVERY_RETENTION_DAYS * 86_400_000),
  });

  // A ping does not move the endpoint's health: it is the user poking it.
  if (task.event.type === 'ping') return { retry: false, outcome: ok ? 'delivered' : 'failed' };

  const update: Record<string, unknown> = { lastDeliveryAt: now, lastStatus: status };
  if (ok) update.consecutiveFailures = 0;
  else if (final) update.consecutiveFailures = FieldValue.increment(1);
  await ref.update(update);

  if (!ok && final) {
    await captureServer(endpoint.ownerId, EVENTS.WEBHOOK_DELIVERY_FAILED, {
      workspace_id: endpoint.workspaceId,
      endpoint_id: task.endpointId,
      type: task.event.type,
      status,
      attempts: attempt,
    });
    const failures = (endpoint.consecutiveFailures ?? 0) + 1;
    if (failures >= DISABLE_AFTER_CONSECUTIVE_FAILURES && endpoint.status === 'active') {
      await ref.update({ status: 'disabled', disabledReason: 'consecutive_failures', updatedAt: now });
      forgetWebhookEndpoints(endpoint.workspaceId);
      await captureServer(endpoint.ownerId, EVENTS.WEBHOOK_ENDPOINT_DISABLED, {
        workspace_id: endpoint.workspaceId,
        endpoint_id: task.endpointId,
        reason: 'consecutive_failures',
      });
    }
  }

  return { retry: !final, outcome: ok ? 'delivered' : 'failed' };
}
