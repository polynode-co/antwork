import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { ssrfSafePost, SsrfError } from '@/lib/ssrf-safe-fetch';
import { log } from '@/lib/log';
import { openSecret, sealSecret } from '@/lib/webhooks/secret';
import { signWebhook } from '@/lib/webhooks/sign';
import type { RoutineDoc } from './routines';

/**
 * MCP Events for ChatGPT (https://developers.openai.com/plugins/build/mcp-events):
 * ChatGPT subscribes to an event on our MCP server (`events/subscribe`, with a
 * callback URL and a `whsec_` secret) and runs a task each time we POST one.
 *
 * One event: `routine.due`, sent by `fire.ts` at each due time of a routine
 * whose trigger is `chatgpt_events`. The agent service answers the JSON-RPC
 * methods by calling the internal route that wraps these functions, so the
 * subscriptions, the secret sealing and the SSRF-safe sender all live here.
 *
 * What OpenAI's doc requires, and where it is done:
 *   - authorization: the subscription belongs to the OAuth user, and the
 *     routine must be in a workspace they belong to (`subscribe`);
 *   - a `whsec_` secret of 24–64 bytes; HTTPS only, no private addresses, no
 *     redirects (`ssrfSafePost`); a signed challenge the callback must echo
 *     before anything is delivered (`verifyCallback`);
 *   - a deterministic subscription id, so a repeat subscribe is the same
 *     subscription (`subscriptionId`); `refreshBefore` granted by us;
 *   - Standard Webhooks signatures and `X-MCP-Subscription-Id` on every POST;
 *     2xx acknowledges; 410 ends the subscription; 413 is not retried.
 */

export const MCP_EVENT_SUBSCRIPTIONS = 'mcp_event_subscriptions';
export const ROUTINE_DUE_EVENT = 'routine.due';
export const MCP_EVENT_SECRET_LABEL = 'mcp-event-secret';
/** How long a subscription lives before ChatGPT must refresh it. */
export const SUBSCRIPTION_TTL_MS = 30 * 86_400_000;
const MAX_BODY_BYTES = 256 * 1024;

/** JSON-RPC errors the agent service relays as they are. `-32015`: the callback did not verify. */
export const RPC_INVALID_PARAMS = -32602;
export const RPC_CALLBACK_UNVERIFIED = -32015;

export type RpcAnswer = { result: Record<string, unknown> } | { rpcError: { code: number; message: string } };

const rpcError = (code: number, message: string): RpcAnswer => ({ rpcError: { code, message } });

export interface McpEventSubscriptionDoc {
  userId: string;
  name: string;
  routineId: string;
  workspaceId: string;
  url: string;
  secretSealed: string;
  createdAt: Timestamp;
  refreshBefore: Timestamp;
  lastDeliveryAt?: Timestamp | null;
  lastStatus?: number | null;
}

const ROUTINE_DUE_DEFINITION = {
  name: ROUTINE_DUE_EVENT,
  description:
    "An Antwork routine's run is due. Run it: call Antwork's get_post_context with this routine_id, follow routine.instructions, and pass routine_id to every create_post, schedule_post and publish_post.",
  delivery: ['webhook'],
  inputSchema: {
    type: 'object',
    properties: { routine_id: { type: 'string', description: 'The Antwork routine to run, from the Routines page.' } },
    required: ['routine_id'],
    additionalProperties: false,
  },
  payloadSchema: {
    type: 'object',
    properties: {
      routine_id: { type: 'string' },
      name: { type: 'string' },
      brief: { type: 'string' },
      due_at: { type: 'string', format: 'date-time' },
      instructions: { type: 'string' },
    },
    required: ['routine_id', 'name', 'brief', 'due_at', 'instructions'],
    additionalProperties: false,
  },
};

export function listMcpEvents(): RpcAnswer {
  return { result: { events: [ROUTINE_DUE_DEFINITION] } };
}

/** Same user, event, arguments and callback → same subscription. */
export function subscriptionId(userId: string, name: string, routineId: string, url: string): string {
  const h = createHash('sha256').update(JSON.stringify([userId, name, routineId, url])).digest('hex').slice(0, 32);
  return `sub_${h}`;
}

/** A Standard Webhooks secret: `whsec_` + base64 of 24–64 bytes. */
export function validEventSecret(secret: unknown): secret is string {
  if (typeof secret !== 'string' || !secret.startsWith('whsec_')) return false;
  const b64 = secret.slice('whsec_'.length);
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(b64)) return false;
  const n = Buffer.from(b64, 'base64').length;
  return n >= 24 && n <= 64;
}

function signedHeaders(secret: string, id: string, subscriptionId: string, body: string): Record<string, string> {
  const ts = Math.floor(Date.now() / 1000);
  return {
    'webhook-id': id,
    'webhook-timestamp': String(ts),
    'webhook-signature': signWebhook(secret, id, ts, body),
    'X-MCP-Subscription-Id': subscriptionId,
    'User-Agent': 'Antwork-MCP-Events/1.0 (+https://antwork.io/docs/mcp)',
  };
}

/** POST the signed challenge; the callback must answer 2xx echoing it. */
export async function verifyCallback(url: string, secret: string, subId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const challenge = randomBytes(24).toString('base64url');
  const body = JSON.stringify({ type: 'verification', challenge });
  try {
    const res = await ssrfSafePost(url, body, {
      headers: signedHeaders(secret, `msg_verification_${randomBytes(8).toString('hex')}`, subId, body),
      timeoutMs: 10_000,
    });
    if (res.status < 200 || res.status >= 300) return { ok: false, message: `The callback answered ${res.status} to the verification challenge.` };
    let echoed: unknown;
    try {
      echoed = (JSON.parse(res.body.toString('utf8')) as { challenge?: unknown }).challenge;
    } catch {
      // error-reporting: log-only — an unparseable answer is a failed verification, said below.
      echoed = null;
    }
    const a = Buffer.from(String(echoed ?? ''));
    const b = Buffer.from(challenge);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, message: 'The callback did not echo the verification challenge.' };
    return { ok: true };
  } catch (error) {
    // error-reporting: log-only — a refused URL or an unreachable callback is the subscriber's to fix; answered as -32015.
    return { ok: false, message: error instanceof SsrfError ? `The callback URL is not allowed: ${error.message}` : 'The callback could not be reached.' };
  }
}

function argsRoutineId(params: Record<string, unknown>): string | null {
  const args = params.arguments as Record<string, unknown> | undefined;
  const id = typeof args?.routine_id === 'string' ? args.routine_id.trim() : '';
  return id && !id.includes('/') && id.length <= 128 ? id : null;
}

function deliveryUrl(params: Record<string, unknown>): string | null {
  const d = params.delivery as Record<string, unknown> | undefined;
  if (d?.mode !== undefined && d.mode !== 'webhook') return null;
  return typeof d?.url === 'string' && d.url.startsWith('https://') ? d.url : null;
}

export async function subscribeMcpEvent(userId: string, params: Record<string, unknown>, now: number = Date.now()): Promise<RpcAnswer> {
  if (params.name !== ROUTINE_DUE_EVENT) return rpcError(RPC_INVALID_PARAMS, `Unknown event "${String(params.name)}". Antwork offers ${ROUTINE_DUE_EVENT}.`);
  const routineId = argsRoutineId(params);
  if (!routineId) return rpcError(RPC_INVALID_PARAMS, '`arguments.routine_id` is required: the routine id from Antwork\'s Routines page.');
  const url = deliveryUrl(params);
  if (!url) return rpcError(RPC_INVALID_PARAMS, '`delivery` must be `{mode: "webhook", url: "https://…", secret}`.');
  const secret = (params.delivery as Record<string, unknown>).secret;
  if (!validEventSecret(secret)) return rpcError(RPC_INVALID_PARAMS, '`delivery.secret` must be a whsec_ secret of 24 to 64 bytes.');

  const db = getAdminDb();
  const routineSnap = await db.collection('routines').doc(routineId).get();
  const routine = routineSnap.exists ? (routineSnap.data() as RoutineDoc) : null;
  if (!routine || !(await isWorkspaceMember(userId, routine.workspaceId))) {
    return rpcError(RPC_INVALID_PARAMS, `No routine "${routineId}" on this Antwork account.`);
  }

  const id = subscriptionId(userId, ROUTINE_DUE_EVENT, routineId, url);
  const ref = db.collection(MCP_EVENT_SUBSCRIPTIONS).doc(id);
  const existing = await ref.get();
  const sameSecret = existing.exists && openSecret(MCP_EVENT_SECRET_LABEL, existing.get('secretSealed')) === secret;
  // A refresh with the same secret is not verified again; a new or rotated one is.
  if (!sameSecret) {
    const verified = await verifyCallback(url, secret, id);
    if (!verified.ok) return rpcError(RPC_CALLBACK_UNVERIFIED, verified.message);
  }
  const sealed = sameSecret ? (existing.get('secretSealed') as string) : sealSecret(MCP_EVENT_SECRET_LABEL, secret);
  if (!sealed) return rpcError(-32603, 'Antwork cannot store event subscriptions right now. Try again later.');

  const ttlRaw = params.ttlMs;
  const ttl = typeof ttlRaw === 'number' && ttlRaw > 0 ? Math.min(ttlRaw, SUBSCRIPTION_TTL_MS) : SUBSCRIPTION_TTL_MS;
  const refreshBefore = now + ttl;
  const doc: McpEventSubscriptionDoc = {
    userId,
    name: ROUTINE_DUE_EVENT,
    routineId,
    workspaceId: routine.workspaceId,
    url,
    secretSealed: sealed,
    createdAt: existing.exists ? (existing.get('createdAt') as Timestamp) : Timestamp.fromMillis(now),
    refreshBefore: Timestamp.fromMillis(refreshBefore),
  };
  await ref.set(doc, { merge: true });
  // ChatGPT is listening again: the "not listening" notice goes now, not at the next hourly check.
  if (routine.listenWarning) await db.collection('routines').doc(routineId).update({ listenWarning: null });
  return { result: { id, refreshBefore: new Date(refreshBefore).toISOString(), cursor: null, truncated: false } };
}

export async function unsubscribeMcpEvent(userId: string, params: Record<string, unknown>): Promise<RpcAnswer> {
  const routineId = argsRoutineId(params);
  const url = deliveryUrl(params);
  if (params.name === ROUTINE_DUE_EVENT && routineId && url) {
    await getAdminDb().collection(MCP_EVENT_SUBSCRIPTIONS).doc(subscriptionId(userId, ROUTINE_DUE_EVENT, routineId, url)).delete();
  }
  // Idempotent: unknown or already gone is the same `{}`.
  return { result: {} };
}

export function routineDueEventBody(routineId: string, doc: Pick<RoutineDoc, 'name' | 'brief'>, dueAt: number, instructions: string) {
  return {
    eventId: `evt_rt_${routineId}_${dueAt}`,
    name: ROUTINE_DUE_EVENT,
    timestamp: new Date(dueAt).toISOString(),
    data: { routine_id: routineId, name: doc.name, brief: doc.brief.slice(0, 4000), due_at: new Date(dueAt).toISOString(), instructions },
    cursor: null,
  };
}

/**
 * How many subscriptions for the routine will still be live at `at`: what a
 * delivery at that time would find. One query, a read per subscription.
 */
export async function liveSubscriptionCount(routineId: string, at: number): Promise<number> {
  const snap = await getAdminDb().collection(MCP_EVENT_SUBSCRIPTIONS).where('routineId', '==', routineId).get();
  return snap.docs.filter((d) => ((d.get('refreshBefore') as Timestamp | undefined)?.toMillis() ?? 0) > at).length;
}

/**
 * Send `routine.due` to every live subscription for the routine. Retried by
 * the fire task while any delivery failed in a way worth retrying; the event
 * id is stable, so a receiver that already got it can tell.
 */
export async function deliverRoutineDueEvents(input: { routineId: string; doc: RoutineDoc; dueAt: number; now?: number }): Promise<{ subscriptions: number; delivered: number; retryable: boolean }> {
  const now = input.now ?? Date.now();
  const db = getAdminDb();
  const snap = await db.collection(MCP_EVENT_SUBSCRIPTIONS).where('routineId', '==', input.routineId).get();
  const live = snap.docs.filter((d) => ((d.get('refreshBefore') as Timestamp | undefined)?.toMillis() ?? 0) > now);
  const instructions = `Call Antwork's get_post_context with routine_id="${input.routineId}", follow routine.instructions exactly, and pass routine_id="${input.routineId}" to every create_post, schedule_post and publish_post.`;
  const event = routineDueEventBody(input.routineId, input.doc, input.dueAt, instructions);
  const body = JSON.stringify(event);
  let delivered = 0;
  let retryable = false;
  if (Buffer.byteLength(body) > MAX_BODY_BYTES) return { subscriptions: live.length, delivered: 0, retryable: false };

  for (const s of live) {
    const sub = s.data() as McpEventSubscriptionDoc;
    // A subscriber who left the workspace gets nothing more, and the subscription goes.
    if (sub.workspaceId !== input.doc.workspaceId || !(await isWorkspaceMember(sub.userId, sub.workspaceId))) {
      await s.ref.delete();
      continue;
    }
    const secret = openSecret(MCP_EVENT_SECRET_LABEL, sub.secretSealed);
    if (!secret) continue;
    try {
      const res = await ssrfSafePost(sub.url, body, { headers: signedHeaders(secret, event.eventId, s.id, body), timeoutMs: 10_000 });
      await s.ref.update({ lastDeliveryAt: Timestamp.fromMillis(now), lastStatus: res.status });
      if (res.status >= 200 && res.status < 300) delivered++;
      else if (res.status === 410) await s.ref.delete();
      else if (res.status !== 413 && (res.status === 429 || res.status >= 500)) retryable = true;
    } catch (error) {
      // error-reporting: log-only — a callback that is down is retried by the fire task; the run records the outcome.
      log.warn('mcp event delivery failed', {
        event: 'mcp_event_delivery_failed',
        scope: 'routines.mcp_events.deliver',
        routineId: input.routineId,
        error: error instanceof Error ? error.message : String(error),
      });
      if (!(error instanceof SsrfError)) retryable = true;
    }
  }
  return { subscriptions: live.length, delivered, retryable };
}
