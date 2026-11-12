import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import { assertPublicUrl } from '@/lib/ssrf-safe-fetch';
import { ownerHasWebhooks } from '@/lib/billing/analytics-access';
import { billingUrl } from '@/lib/billing/limit-reply';
import { generateWebhookSecret, sealWebhookSecret } from './secret';
import { buildWebhookEvent, enqueueWebhookEvent, forgetWebhookEndpoints } from './emit';
import {
  MAX_ENDPOINTS_PER_WORKSPACE,
  WEBHOOK_DELIVERIES_COLLECTION,
  WEBHOOK_ENDPOINTS_COLLECTION,
  WEBHOOK_EVENT_TYPES,
  isWebhookEventType,
  type WebhookEndpointDoc,
  type WebhookEventType,
} from './types';

/**
 * Managing webhook endpoints: the one engine behind the web app's Developer
 * page (`/api/workspace/[id]/webhooks/*`) and `/api/v1/webhooks/*`, so the
 * two cannot disagree about what a valid endpoint is or who may change one.
 *
 * Who: anyone allowed `edit_settings` in the workspace (owner and admins on
 * Agency, every member otherwise), the same gate as the workspace settings
 * they sit beside. A member without it, or a stranger, is told the endpoint
 * does not exist rather than that it is forbidden, except when they are a
 * member and the workspace itself is the subject (`role_forbidden`).
 *
 * Refusals are snake_case codes the two surfaces map to their own envelopes.
 */

export type WebhookRefusalCode =
  | 'webhook_not_found'
  | 'workspace_not_found'
  | 'role_forbidden'
  | 'invalid_webhook_url'
  | 'invalid_events'
  | 'invalid_description'
  | 'invalid_status'
  | 'webhook_limit'
  | 'webhooks_requires_upgrade';

export interface WebhookRefusal {
  ok: false;
  code: WebhookRefusalCode;
  message: string;
  param?: string;
}

export interface PublicWebhook {
  object: 'webhook';
  id: string;
  workspaceId: string;
  url: string;
  events: WebhookEventType[];
  description: string | null;
  status: 'active' | 'disabled';
  disabledReason: string | null;
  consecutiveFailures: number;
  lastDeliveryAt: string | null;
  lastStatus: number | null;
  createdAt: string | null;
}

export interface PublicDelivery {
  object: 'webhook_delivery';
  id: string;
  eventId: string;
  type: string;
  attempt: number;
  ok: boolean;
  final: boolean;
  status: number | null;
  latencyMs: number | null;
  error: string | null;
  createdAt: string | null;
}

const MAX_URL_LENGTH = 2048;
const MAX_DESCRIPTION_LENGTH = 200;

const refuse = (code: WebhookRefusalCode, message: string, param?: string): WebhookRefusal => ({ ok: false, code, message, param });

const iso = (v: unknown): string | null => {
  const t = v as { toDate?: () => Date } | undefined;
  return typeof t?.toDate === 'function' ? t.toDate().toISOString() : null;
};

export function serializeWebhook(id: string, d: WebhookEndpointDoc): PublicWebhook {
  return {
    object: 'webhook',
    id,
    workspaceId: d.workspaceId,
    url: d.url,
    events: d.events ?? [],
    description: d.description ?? null,
    status: d.status,
    disabledReason: d.disabledReason ?? null,
    consecutiveFailures: d.consecutiveFailures ?? 0,
    lastDeliveryAt: iso(d.lastDeliveryAt),
    lastStatus: d.lastStatus ?? null,
    createdAt: iso(d.createdAt),
  };
}

async function validUrl(raw: unknown): Promise<{ ok: true; url: string } | WebhookRefusal> {
  if (typeof raw !== 'string' || !raw.trim() || raw.length > MAX_URL_LENGTH) {
    return refuse('invalid_webhook_url', `\`url\` must be an https URL of at most ${MAX_URL_LENGTH} characters.`, 'url');
  }
  const url = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    // error-reporting: log-only — the caller's typo, answered by the refusal below.
    return refuse('invalid_webhook_url', '`url` is not a valid URL.', 'url');
  }
  if (parsed.protocol !== 'https:') return refuse('invalid_webhook_url', '`url` must use https.', 'url');
  if (parsed.port && parsed.port !== '443') return refuse('invalid_webhook_url', '`url` must use the default https port.', 'url');
  if (parsed.username || parsed.password) return refuse('invalid_webhook_url', '`url` must not carry a username or password.', 'url');
  try {
    // Fast feedback only: every delivery checks again, at connect time.
    await assertPublicUrl(url);
  } catch {
    // error-reporting: log-only — a private or unresolvable host is the caller's; refused below.
    return refuse('invalid_webhook_url', '`url` must resolve to a public address.', 'url');
  }
  return { ok: true, url };
}

function validEvents(raw: unknown): { ok: true; events: WebhookEventType[] } | WebhookRefusal {
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every(isWebhookEventType)) {
    return refuse('invalid_events', `\`events\` must be a non-empty array of: ${WEBHOOK_EVENT_TYPES.join(', ')}.`, 'events');
  }
  return { ok: true, events: [...new Set(raw as WebhookEventType[])] };
}

function validDescription(raw: unknown): { ok: true; description: string | null } | WebhookRefusal {
  if (raw === undefined || raw === null || raw === '') return { ok: true, description: null };
  if (typeof raw !== 'string' || raw.length > MAX_DESCRIPTION_LENGTH) {
    return refuse('invalid_description', `\`description\` must be a string of at most ${MAX_DESCRIPTION_LENGTH} characters.`, 'description');
  }
  return { ok: true, description: raw.trim() || null };
}

/**
 * Webhooks are a paid-plan feature (Free has none, `plans.json`); the
 * workspace owner's plan decides, as for comments. Checked where a webhook is
 * created or sent a test. Deliveries stop on Free too (`emit.ts`), so an
 * endpoint made on a trial goes quiet after a downgrade and resumes on upgrade.
 */
async function planGate(workspaceId: string): Promise<WebhookRefusal | null> {
  const owner = (await getAdminDb().collection('workspaces').doc(workspaceId).get()).get('ownerId') as string | undefined;
  if (await ownerHasWebhooks(owner)) return null;
  return refuse(
    'webhooks_requires_upgrade',
    `Webhooks are part of every paid plan, and this workspace's owner is on Free. Upgrade: ${billingUrl('webhooks', { plan: 'builder', reason: 'webhooks', workspaceId })}`,
  );
}

/** May `userId` manage the webhooks of `workspaceId`? A non-member reads as not found. */
async function workspaceGate(userId: string, workspaceId: string): Promise<WebhookRefusal | null> {
  if (!(await isWorkspaceMember(userId, workspaceId))) {
    return refuse('workspace_not_found', `No workspace \`${workspaceId}\` on this account.`, 'workspaceId');
  }
  if (!(await canInWorkspace(userId, workspaceId, 'edit_settings'))) {
    return refuse('role_forbidden', "Only the workspace's owner and admins can manage its webhooks.");
  }
  return null;
}

async function loadOwned(userId: string, endpointId: string) {
  const ref = getAdminDb().collection(WEBHOOK_ENDPOINTS_COLLECTION).doc(endpointId);
  const snap = await ref.get();
  const notFound = refuse('webhook_not_found', `No webhook \`${endpointId}\` on this account.`);
  if (!snap.exists) return notFound;
  const doc = snap.data() as WebhookEndpointDoc;
  if (!(await canInWorkspace(userId, doc.workspaceId, 'edit_settings'))) return notFound;
  return { ok: true as const, ref, doc };
}

export async function listWebhooks(userId: string, workspaceId: string) {
  const gate = await workspaceGate(userId, workspaceId);
  if (gate) return gate;
  const snap = await getAdminDb().collection(WEBHOOK_ENDPOINTS_COLLECTION).where('workspaceId', '==', workspaceId).get();
  const webhooks = snap.docs
    .map((d) => serializeWebhook(d.id, d.data() as WebhookEndpointDoc))
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  return { ok: true as const, webhooks };
}

/** Creates an endpoint. `secret` is returned this once; only its sealed form is stored. */
export async function createWebhook(
  userId: string,
  workspaceId: string,
  input: { url?: unknown; events?: unknown; description?: unknown },
  createdVia: 'web' | 'api',
) {
  const gate = await workspaceGate(userId, workspaceId);
  if (gate) return gate;
  const plan = await planGate(workspaceId);
  if (plan) return plan;
  const url = await validUrl(input.url);
  if (!url.ok) return url;
  const events = validEvents(input.events);
  if (!events.ok) return events;
  const description = validDescription(input.description);
  if (!description.ok) return description;

  const db = getAdminDb();
  const existing = await db.collection(WEBHOOK_ENDPOINTS_COLLECTION).where('workspaceId', '==', workspaceId).get();
  if (existing.size >= MAX_ENDPOINTS_PER_WORKSPACE) {
    return refuse('webhook_limit', `A workspace can have at most ${MAX_ENDPOINTS_PER_WORKSPACE} webhooks. Delete one first.`);
  }

  const secret = generateWebhookSecret();
  const sealed = sealWebhookSecret(secret);
  if (!sealed) throw new Error('webhook secret sealing key is not configured (MCP_CONNECT_SECRET)');

  const owner = (await db.collection('workspaces').doc(workspaceId).get()).get('ownerId') as string | undefined;
  const now = Timestamp.now();
  const doc: WebhookEndpointDoc = {
    ownerId: owner ?? userId,
    workspaceId,
    url: url.url,
    events: events.events,
    description: description.description,
    secretSealed: sealed,
    status: 'active',
    disabledReason: null,
    createdVia,
    createdAt: now,
    updatedAt: now,
    consecutiveFailures: 0,
    lastDeliveryAt: null,
    lastStatus: null,
  };
  const ref = db.collection(WEBHOOK_ENDPOINTS_COLLECTION).doc();
  await ref.set({ ...doc, createdBy: userId });
  forgetWebhookEndpoints(workspaceId);
  return { ok: true as const, webhook: serializeWebhook(ref.id, doc), secret };
}

export async function getWebhook(userId: string, endpointId: string) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  return { ok: true as const, webhook: serializeWebhook(endpointId, owned.doc) };
}

export async function updateWebhook(
  userId: string,
  endpointId: string,
  input: { url?: unknown; events?: unknown; description?: unknown; status?: unknown },
) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  const patch: Partial<WebhookEndpointDoc> = {};
  if (input.url !== undefined) {
    const url = await validUrl(input.url);
    if (!url.ok) return url;
    patch.url = url.url;
  }
  if (input.events !== undefined) {
    const events = validEvents(input.events);
    if (!events.ok) return events;
    patch.events = events.events;
  }
  if (input.description !== undefined) {
    const description = validDescription(input.description);
    if (!description.ok) return description;
    patch.description = description.description;
  }
  if (input.status !== undefined) {
    if (input.status !== 'active' && input.status !== 'disabled') {
      return refuse('invalid_status', '`status` must be `active` or `disabled`.', 'status');
    }
    patch.status = input.status;
    // Switching it back on is a fresh start; switching it off is the user's call.
    patch.disabledReason = input.status === 'disabled' ? 'user' : null;
    if (input.status === 'active') patch.consecutiveFailures = 0;
  }
  const next = { ...patch, updatedAt: Timestamp.now() };
  await owned.ref.update(next);
  forgetWebhookEndpoints(owned.doc.workspaceId);
  return { ok: true as const, webhook: serializeWebhook(endpointId, { ...owned.doc, ...next }) };
}

export async function deleteWebhook(userId: string, endpointId: string) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  await owned.ref.delete();
  forgetWebhookEndpoints(owned.doc.workspaceId);
  return { ok: true as const };
}

/** A new secret; the old one stops signing at once. */
export async function rotateWebhookSecret(userId: string, endpointId: string) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  const secret = generateWebhookSecret();
  const sealed = sealWebhookSecret(secret);
  if (!sealed) throw new Error('webhook secret sealing key is not configured (MCP_CONNECT_SECRET)');
  await owned.ref.update({ secretSealed: sealed, updatedAt: Timestamp.now() });
  return { ok: true as const, webhook: serializeWebhook(endpointId, owned.doc), secret };
}

/** Queue a `ping` event to the endpoint, active or not. Its result shows in the deliveries. */
export async function sendTestWebhook(userId: string, endpointId: string) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  const plan = await planGate(owned.doc.workspaceId);
  if (plan) return plan;
  const event = buildWebhookEvent('ping', owned.doc.workspaceId, {
    message: 'A test event from Antwork. Verify its signature, then answer 2xx.',
    webhookId: endpointId,
  });
  const queued = await enqueueWebhookEvent([endpointId], event);
  if (queued === 0) throw new Error('webhook test event could not be queued');
  return { ok: true as const, eventId: event.id };
}

export async function listWebhookDeliveries(userId: string, endpointId: string, limit = 50) {
  const owned = await loadOwned(userId, endpointId);
  if (!owned.ok) return owned;
  const snap = await getAdminDb()
    .collection(WEBHOOK_DELIVERIES_COLLECTION)
    .where('endpointId', '==', endpointId)
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  const deliveries: PublicDelivery[] = snap.docs.map((d) => {
    const x = d.data() as Record<string, unknown>;
    return {
      object: 'webhook_delivery',
      id: d.id,
      eventId: String(x.eventId ?? ''),
      type: String(x.type ?? ''),
      attempt: Number(x.attempt ?? 1),
      ok: x.ok === true,
      final: x.final === true,
      status: typeof x.status === 'number' ? x.status : null,
      latencyMs: typeof x.latencyMs === 'number' ? x.latencyMs : null,
      error: typeof x.error === 'string' ? x.error : null,
      createdAt: iso(x.createdAt),
    };
  });
  return { ok: true as const, deliveries };
}
