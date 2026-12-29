import { randomBytes } from 'node:crypto';
import { ownerHasWebhooks } from '@/lib/billing/analytics-access';
import { getAdminDb } from '@/lib/firebase-admin';
import { serializeAccount, serializePost } from '@/lib/api-v1/serialize';
import { isYouTubePlatform } from '@/lib/api-v1/youtube-off-api';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { log } from '@/lib/log';
import { queueSlack, syncSlackForPost } from '@/lib/slack/deliver';
import {
  WEBHOOK_ENDPOINTS_COLLECTION,
  type DeliverableEventType,
  type WebhookEndpointDoc,
  type WebhookEvent,
  type WebhookEventType,
} from './types';

/**
 * Turn a state change into one queued delivery per subscribed endpoint.
 *
 * Called from the lifecycle choke points (publish worker, `capturePublishFailure`,
 * the scheduling sequences, token refresh, disconnect). Two promises to them:
 *
 *   - **It never throws.** A webhook is a side effect of a publish, never a
 *     condition of one; every failure here is a log line.
 *   - **It is cheap when nobody listens**:
 *     one read of the workspace's endpoints, cached per instance for a
 *     minute, and nothing else. The post or account is read only when an
 *     endpoint wants the event.
 *
 * YouTube posts and channels send no webhook, the same rule as the REST API
 * (`youtube-off-api.ts`). Slack messages about them are not webhooks and still go.
 *
 * The cache means an endpoint created a moment ago can miss events on another
 * instance for up to `CACHE_TTL_MS`. Acceptable: registration answers with
 * "send test", which does not go through here.
 */

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; endpoints: { id: string; events: WebhookEventType[] }[] }>();

/** Drop a workspace's cached endpoints (after a create, update or delete on this instance). */
export function forgetWebhookEndpoints(workspaceId: string): void {
  cache.delete(workspaceId);
}

async function activeEndpoints(workspaceId: string) {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.endpoints;
  const snap = await getAdminDb()
    .collection(WEBHOOK_ENDPOINTS_COLLECTION)
    .where('workspaceId', '==', workspaceId)
    .where('status', '==', 'active')
    .get();
  // Free has no webhooks (`plans.json`): an endpoint made on a trial or a paid
  // plan stays, but nothing is delivered to it until the owner pays again.
  // Cached with the endpoints, so it is one owner read a minute per workspace.
  const owner = snap.empty ? undefined : (snap.docs[0].data() as WebhookEndpointDoc).ownerId;
  const endpoints = snap.empty || !(await ownerHasWebhooks(owner))
    ? []
    : snap.docs.map((d) => ({ id: d.id, events: ((d.data() as WebhookEndpointDoc).events ?? []) as WebhookEventType[] }));
  cache.set(workspaceId, { at: Date.now(), endpoints });
  return endpoints;
}

export function newWebhookEventId(): string {
  return `evt_${randomBytes(12).toString('hex')}`;
}

export function buildWebhookEvent(type: DeliverableEventType, workspaceId: string, data: Record<string, unknown>): WebhookEvent {
  return { id: newWebhookEventId(), type, createdAt: new Date().toISOString(), workspaceId, data };
}

/** Queue `event` to each endpoint. Returns how many were queued. */
export async function enqueueWebhookEvent(endpointIds: string[], event: WebhookEvent): Promise<number> {
  let queued = 0;
  for (const endpointId of endpointIds) {
    try {
      await CloudTasksService.enqueueWebhookDelivery({ endpointId, event });
      queued++;
    } catch (error) {
      // error-reporting: log-only — a lost webhook is recorded here, and the
      // state change it describes already happened and stays visible in the API.
      log.error('webhook enqueue failed', {
        event: 'webhook_enqueue_failed',
        scope: 'webhooks.enqueue',
        endpointId,
        type: event.type,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return queued;
}

async function emit(
  type: WebhookEventType,
  workspaceId: string | null | undefined,
  load: () => Promise<Record<string, unknown> | null>,
): Promise<void> {
  if (!workspaceId) return;
  try {
    const targets = (await activeEndpoints(workspaceId)).filter((e) => e.events.includes(type));
    if (targets.length === 0) return;
    const data = await load();
    if (!data) return;
    await enqueueWebhookEvent(targets.map((t) => t.id), buildWebhookEvent(type, workspaceId, data));
  } catch (error) {
    // error-reporting: log-only — see the module comment: never a condition of the caller.
    log.error('webhook emit failed', {
      event: 'webhook_emit_failed',
      scope: 'webhooks.emit',
      type,
      workspaceId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

/** A post event, with the post as `GET /v1/posts/{id}` returns it, read after the write. */
export function emitPostEvent(
  type: Extract<WebhookEventType, `post.${string}`>,
  postId: string,
  workspaceId: string | null | undefined,
): Promise<void> {
  // The event is named for the state the post is in, so it is sent only when
  // the post is really in it: a caller that fires a moment early, or a status
  // another write already moved on, sends nothing rather than a lie.
  const expected = type.slice('post.'.length);
  return Promise.all([webhookPostEvent(type, postId, workspaceId, expected), slackPostEvent(type, postId, workspaceId)]).then(() => undefined);
}

/**
 * The same lifecycle moments for the workspace's Slack (`src/lib/slack/`): a
 * failure or a publish is posted, and any open message naming the post is
 * redrawn so its buttons go. `deliverSlack` re-reads the post, so a status
 * that moved on sends nothing. Never throws, like `emit`.
 */
async function slackPostEvent(type: WebhookEventType, postId: string, workspaceId: string | null | undefined): Promise<void> {
  if (type === 'post.failed') return queueSlack('failure', workspaceId, { postIds: [postId] });
  if (type === 'post.published') await queueSlack('published', workspaceId, { postIds: [postId] });
  await syncSlackForPost(postId, workspaceId);
}

function webhookPostEvent(
  type: Extract<WebhookEventType, `post.${string}`>,
  postId: string,
  workspaceId: string | null | undefined,
  expected: string,
): Promise<void> {
  return emit(type, workspaceId, async () => {
    const snap = await getAdminDb().collection('posts').doc(postId).get();
    if (!snap.exists) return null;
    const data = snap.data() as Record<string, unknown>;
    if (data.status !== expected || data.deletedAt || isYouTubePlatform(data.platform)) return null;
    return { post: serializePost(postId, data) };
  });
}

/** An account event, with the account as `GET /v1/accounts/{id}` returns it. */
export function emitAccountEvent(
  type: Extract<WebhookEventType, `account.${string}`>,
  accountId: string,
  workspaceId: string | null | undefined,
): Promise<void> {
  const slack = type === 'account.needs_reconnect' ? queueSlack('reconnect', workspaceId, { accountId }) : Promise.resolve();
  const webhook = emit(type, workspaceId, async () => {
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    if (!snap.exists) return null;
    const data = snap.data() as Record<string, unknown>;
    return isYouTubePlatform(data.platform) ? null : { account: serializeAccount(accountId, data) };
  });
  return Promise.all([webhook, slack]).then(() => undefined);
}
