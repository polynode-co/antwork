import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { canInWorkspace, isWorkspaceMember } from '@/lib/workspace-access';
import { log } from '@/lib/log';
import { SlackError, describeFetchError, exchangeInstallCode, isSlackWebhookUrl, postWebhook, slackApi, slackAppConfig } from './api';
import { openInstallState, openSlackSecret, sealInstallState, sealSlackSecret } from './crypto';
import {
  DEFAULT_SLACK_EVENTS,
  SLACK_CONNECTIONS_COLLECTION,
  SLACK_SCOPES,
  isSlackEvent,
  type PublicSlackConnection,
  type SlackConnectionDoc,
  type SlackEvent,
} from './types';

/**
 * A workspace's Slack connection: connect (the app's install, or a pasted
 * webhook), change which events it gets, test, remove. The engine behind
 * `/api/workspace/[workspaceId]/slack/*` and the install callback.
 *
 * Who: anyone allowed `edit_settings` in the workspace, the same gate as
 * webhooks and the workspace settings they sit beside.
 */

export type SlackRefusalCode =
  | 'workspace_not_found'
  | 'role_forbidden'
  | 'slack_not_connected'
  | 'slack_app_unavailable'
  | 'slack_unconfigured'
  | 'invalid_webhook_url'
  | 'invalid_events'
  | 'slack_refused';

export interface SlackRefusal {
  ok: false;
  code: SlackRefusalCode;
  message: string;
}

const refuse = (code: SlackRefusalCode, message: string): SlackRefusal => ({ ok: false, code, message });

const iso = (v: unknown): string | null => {
  const t = v as { toDate?: () => Date } | undefined;
  return typeof t?.toDate === 'function' ? t.toDate().toISOString() : null;
};

export function serializeSlackConnection(d: SlackConnectionDoc): PublicSlackConnection {
  return {
    kind: d.kind,
    teamName: d.teamName ?? null,
    channelName: d.channelName ?? null,
    events: (d.events ?? []).filter(isSlackEvent),
    status: d.status,
    lastError: d.lastError ?? null,
    lastPostedAt: iso(d.lastPostedAt),
    createdAt: iso(d.createdAt),
  };
}

const ref = (workspaceId: string) => getAdminDb().collection(SLACK_CONNECTIONS_COLLECTION).doc(workspaceId);

export async function readSlackConnection(workspaceId: string): Promise<SlackConnectionDoc | null> {
  const snap = await ref(workspaceId).get();
  return snap.exists ? (snap.data() as SlackConnectionDoc) : null;
}

// ── The hot path's cache ────────────────────────────────────────────────────

/**
 * Which events a workspace's Slack wants, cached per instance for a minute,
 * like webhook endpoints (`webhooks/emit.ts`). A workspace without Slack costs the publish
 * path one cached read and nothing else.
 */
const CACHE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; listens: { kind: SlackConnectionDoc['kind']; events: SlackEvent[] } | null }>();

export function forgetSlackConnection(workspaceId: string): void {
  cache.delete(workspaceId);
}

export async function slackListening(workspaceId: string): Promise<{ kind: SlackConnectionDoc['kind']; events: SlackEvent[] } | null> {
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.listens;
  const doc = await readSlackConnection(workspaceId);
  const listens = doc && doc.status === 'active' ? { kind: doc.kind, events: (doc.events ?? []).filter(isSlackEvent) } : null;
  cache.set(workspaceId, { at: Date.now(), listens });
  return listens;
}

// ── Managing it ─────────────────────────────────────────────────────────────

async function gate(userId: string, workspaceId: string): Promise<SlackRefusal | null> {
  if (await canInWorkspace(userId, workspaceId, 'edit_settings')) return null;
  if (await isWorkspaceMember(userId, workspaceId)) {
    return refuse('role_forbidden', 'Only the owner or an admin of this workspace can change its Slack connection.');
  }
  return refuse('workspace_not_found', 'Workspace not found.');
}

export async function getSlackSettings(
  userId: string,
  workspaceId: string,
): Promise<{ ok: true; connection: PublicSlackConnection | null; appAvailable: boolean } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  const doc = await readSlackConnection(workspaceId);
  return { ok: true, connection: doc ? serializeSlackConnection(doc) : null, appAvailable: slackAppConfig() !== null };
}

/** The app's install page; `state` ties the callback to this person and workspace. */
export async function startSlackInstall(userId: string, workspaceId: string): Promise<{ ok: true; url: string } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  const config = slackAppConfig();
  if (!config) return refuse('slack_app_unavailable', 'The Antwork Slack app is not set up here. Paste an incoming webhook URL instead.');
  const state = sealInstallState({ workspaceId, userId });
  if (!state) return refuse('slack_unconfigured', 'Slack is not configured on this server.');
  const url = new URL('https://slack.com/oauth/v2/authorize');
  url.searchParams.set('client_id', config.clientId);
  url.searchParams.set('scope', SLACK_SCOPES.join(','));
  url.searchParams.set('redirect_uri', config.redirectUri);
  url.searchParams.set('state', state);
  return { ok: true, url: url.toString() };
}

async function save(
  workspaceId: string,
  connectedBy: string,
  input: Pick<SlackConnectionDoc, 'kind' | 'teamId' | 'teamName' | 'channelId' | 'channelName'> & { secret: string },
): Promise<SlackConnectionDoc> {
  const sealed = sealSlackSecret(input.secret);
  if (!sealed) throw new SlackError('Slack is not configured on this server.', 'slack_unconfigured');
  const previous = await readSlackConnection(workspaceId);
  const now = Timestamp.now();
  const doc: SlackConnectionDoc = {
    workspaceId,
    kind: input.kind,
    secretSealed: sealed,
    teamId: input.teamId,
    teamName: input.teamName,
    channelId: input.channelId,
    channelName: input.channelName,
    // Reconnecting keeps the switches the workspace already chose.
    events: previous?.events?.length ? previous.events.filter(isSlackEvent) : [...DEFAULT_SLACK_EVENTS],
    status: 'active',
    lastError: null,
    failingSince: null,
    lastPostedAt: null,
    connectedBy,
    createdAt: now,
    updatedAt: now,
  };
  await ref(workspaceId).set(doc);
  forgetSlackConnection(workspaceId);
  return doc;
}

/**
 * The install callback: trade the code for a bot token, store it, say hello
 * in the channel. The state must open, be unexpired, and its person must
 * still be allowed to change the workspace's settings.
 */
export async function completeSlackInstall(input: {
  code: string;
  state: string;
}): Promise<{ ok: true; workspaceId: string; userId: string; teamId: string | null } | (SlackRefusal & { workspaceId?: string })> {
  const config = slackAppConfig();
  if (!config) return refuse('slack_app_unavailable', 'The Antwork Slack app is not set up here.');
  const state = openInstallState(input.state);
  if (state === 'invalid') return refuse('slack_refused', 'This Slack link is invalid. Start again from the Slack page.');
  if (state === 'expired') return refuse('slack_refused', 'This Slack link expired. Start again from the Slack page.');
  const refused = await gate(state.userId, state.workspaceId);
  if (refused) return { ...refused, workspaceId: state.workspaceId };

  let installed;
  try {
    installed = await exchangeInstallCode(config, input.code);
  } catch (err) {
    // error-reporting: log-only — Slack refused the code (expired, reused): the
    // callback shows why; anything that is not Slack's answer is rethrown.
    if (!(err instanceof SlackError)) throw err;
    return { ...refuse('slack_refused', err.message), workspaceId: state.workspaceId };
  }
  const doc = await save(state.workspaceId, state.userId, {
    kind: 'app',
    secret: installed.accessToken,
    teamId: installed.teamId,
    teamName: installed.teamName,
    channelId: installed.channelId,
    channelName: installed.channelName,
  });
  await hello(state.workspaceId, doc);
  return { ok: true, workspaceId: state.workspaceId, userId: state.userId, teamId: installed.teamId };
}

/** Connect a pasted incoming webhook. Posts a hello first, so a wrong URL is caught here. */
export async function setSlackWebhook(
  userId: string,
  workspaceId: string,
  rawUrl: unknown,
): Promise<{ ok: true; connection: PublicSlackConnection } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (!isSlackWebhookUrl(url)) {
    return refuse('invalid_webhook_url', 'Paste a Slack incoming webhook URL: https://hooks.slack.com/services/…');
  }
  const name = await workspaceName(workspaceId);
  try {
    await postWebhook(url, { text: helloText(name) });
  } catch (err) {
    // error-reporting: log-only — a wrong or removed webhook URL, answered as a refusal.
    if (!(err instanceof SlackError)) throw err;
    return refuse('slack_refused', `Slack refused the webhook: ${err.message}`);
  }
  const doc = await save(workspaceId, userId, { kind: 'webhook', secret: url, teamId: null, teamName: null, channelId: null, channelName: null });
  return { ok: true, connection: serializeSlackConnection(doc) };
}

export async function updateSlackEvents(
  userId: string,
  workspaceId: string,
  rawEvents: unknown,
): Promise<{ ok: true; connection: PublicSlackConnection } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  if (!Array.isArray(rawEvents) || !rawEvents.every(isSlackEvent)) {
    return refuse('invalid_events', 'Pick events from: drafts, approvals, failures, reconnects, published.');
  }
  const doc = await readSlackConnection(workspaceId);
  if (!doc) return refuse('slack_not_connected', 'Slack is not connected.');
  const events = [...new Set(rawEvents as SlackEvent[])];
  // Turning events back on after the connection was switched off is how it is switched on again.
  const update = { events, status: 'active' as const, failingSince: null, updatedAt: Timestamp.now() };
  await ref(workspaceId).update(update);
  forgetSlackConnection(workspaceId);
  return { ok: true, connection: serializeSlackConnection({ ...doc, ...update }) };
}

const helloText = (name: string) =>
  `Antwork is connected for "${name}". Drafts waiting to be sent, posts waiting for approval and anything that fails to publish will show up here.`;

async function workspaceName(workspaceId: string): Promise<string> {
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const name = snap.data()?.name;
  return typeof name === 'string' && name ? name : 'your workspace';
}

/** Post to the connection's channel. The app's message id comes back; a webhook's does not. */
export async function postToConnection(
  doc: SlackConnectionDoc,
  payload: { text: string; blocks?: unknown[] },
  fetchFn: typeof fetch = fetch,
): Promise<{ channel: string; ts: string } | null> {
  const secret = openSlackSecret(doc.secretSealed);
  if (!secret) throw new SlackError('The Slack connection can no longer be read. Connect Slack again.', 'unsealable');
  if (doc.kind === 'webhook') {
    await postWebhook(secret, payload, fetchFn);
    return null;
  }
  if (!doc.channelId) throw new SlackError('No channel was picked when Slack was connected. Connect it again.', 'no_channel');
  const res = await slackApi<{ ok: boolean; channel: string; ts: string }>(
    'chat.postMessage',
    secret,
    { channel: doc.channelId, ...payload, unfurl_links: false, unfurl_media: false },
    fetchFn,
  );
  return { channel: res.channel, ts: res.ts };
}

async function hello(workspaceId: string, doc: SlackConnectionDoc): Promise<void> {
  try {
    await postToConnection(doc, { text: helloText(await workspaceName(workspaceId)) });
  } catch (err) {
    // error-reporting: log-only — the connection is saved; the page shows the error and "Send test" retries it.
    await ref(workspaceId).update({ lastError: err instanceof SlackError ? err.message : describeFetchError(err) });
  }
}

export async function testSlack(userId: string, workspaceId: string): Promise<{ ok: true; error: string | null } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  const doc = await readSlackConnection(workspaceId);
  if (!doc) return refuse('slack_not_connected', 'Slack is not connected.');
  try {
    await postToConnection(doc, { text: `Test from Antwork ("${await workspaceName(workspaceId)}"). This is where your posts will show up.` });
    await ref(workspaceId).update({ lastError: null, failingSince: null, updatedAt: Timestamp.now() });
    return { ok: true, error: null };
  } catch (err) {
    // error-reporting: log-only — Slack's answer to the test, shown on the page and stored on the connection.
    if (!(err instanceof SlackError)) throw err;
    await ref(workspaceId).update({ lastError: err.message });
    return { ok: true, error: err.message };
  }
}

/** Remove the connection. The app's token is revoked too, so the bot leaves the Slack workspace's apps. */
export async function deleteSlack(userId: string, workspaceId: string): Promise<{ ok: true; kind: SlackConnectionDoc['kind'] } | SlackRefusal> {
  const refused = await gate(userId, workspaceId);
  if (refused) return refused;
  const doc = await readSlackConnection(workspaceId);
  if (!doc) return refuse('slack_not_connected', 'Slack is not connected.');
  await ref(workspaceId).delete();
  forgetSlackConnection(workspaceId);
  if (doc.kind === 'app') {
    const token = openSlackSecret(doc.secretSealed);
    if (token) {
      await slackApi('auth.revoke', token, {}).catch((err: unknown) => {
        // error-reporting: log-only — the connection is gone either way; an unrevoked token can no longer be read by us.
        log.warn('slack token revoke failed', { event: 'slack_revoke_failed', workspaceId, error: describeFetchError(err) });
      });
    }
  }
  return { ok: true, kind: doc.kind };
}
