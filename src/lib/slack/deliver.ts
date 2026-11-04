import { Timestamp } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { serializePost } from '@/lib/api-v1/serialize';
import { composeUrl } from '@/lib/compose/compose-focus';
import { getPlatformSpecs, isMediaRequired } from '@/lib/platforms/common/media-specs';
import { CloudTasksService } from '@/services/cloud-tasks-service';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { log } from '@/lib/log';
import { MAX_DELIVERY_ATTEMPTS } from '@/lib/webhooks/types';
import { SlackError, appUrl, describeFetchError, slackApi } from './api';
import { ACTIONABLE_STATUS, messageBlocks, messageText, type PostForSlack } from './blocks';
import { forgetSlackConnection, postToConnection, readSlackConnection, slackListening } from './connection';
import { openSlackSecret } from './crypto';
import {
  DISABLE_AFTER_MS,
  EVENT_FOR_KIND,
  FATAL_SLACK_ERRORS,
  RECONNECT_REPEAT_MS,
  SLACK_CONNECTIONS_COLLECTION,
  SLACK_MESSAGES_COLLECTION,
  type SlackConnectionDoc,
  type SlackMessageDoc,
  type SlackMessageKind,
  type SlackTask,
} from './types';

type Json = Record<string, unknown>;

// ── Queueing (the hot path) ─────────────────────────────────────────────────

/**
 * Queue one Slack message about posts or an account. Called from the
 * lifecycle choke points; two promises to them, as `emitWebhookEvent` makes:
 * it never throws, and it is one cached read when the workspace has no Slack.
 */
export async function queueSlack(
  kind: SlackMessageKind,
  workspaceId: string | null | undefined,
  ref: { postIds?: string[]; accountId?: string },
  delaySeconds = 0,
): Promise<void> {
  if (!workspaceId) return;
  try {
    const listens = await slackListening(workspaceId);
    if (!listens || !listens.events.includes(EVENT_FOR_KIND[kind])) return;
    const task: SlackTask = { workspaceId, kind, ...ref };
    await CloudTasksService.enqueueSlackDelivery(task, delaySeconds);
  } catch (error) {
    // error-reporting: log-only — a Slack message is a side effect, never a
    // condition of the publish, draft or hold that triggered it.
    log.error('slack enqueue failed', {
      event: 'slack_enqueue_failed',
      scope: 'slack.enqueue',
      workspaceId,
      kind,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

// ── Reading what a message shows ────────────────────────────────────────────

const STATUS_FOR_KIND: Partial<Record<SlackMessageKind, string>> = { ...ACTIONABLE_STATUS, published: 'published' };

async function readPosts(postIds: string[]): Promise<Map<string, Json>> {
  const ids = [...new Set(postIds)].filter(Boolean);
  const out = new Map<string, Json>();
  if (!ids.length) return out;
  const db = getAdminDb();
  const snaps = await db.getAll(...ids.map((id) => db.collection('posts').doc(id)));
  for (const s of snaps) if (s.exists) out.set(s.id, s.data() as Json);
  return out;
}

/**
 * The posts a drafts or approvals message is about: the task's, plus their
 * siblings (one post with a version per network is one `campaignId`), so a
 * post drafted on five networks is one message, not five.
 */
async function postsForTask(task: SlackTask): Promise<{ groupKey: string; postIds: string[] } | null> {
  const wanted = STATUS_FOR_KIND[task.kind];
  const posts = await readPosts(task.postIds ?? []);
  const live = [...posts.entries()].filter(([, d]) => d.workspaceId === task.workspaceId && !d.deletedAt && d.status === wanted);
  if (!live.length) return null;

  const campaignId = typeof live[0][1].campaignId === 'string' ? (live[0][1].campaignId as string) : null;
  if (campaignId && (task.kind === 'drafts' || task.kind === 'approvals')) {
    const siblings = await getAdminDb().collection('posts').where('campaignId', '==', campaignId).limit(30).get();
    const ids = siblings.docs
      .filter((d) => d.data().workspaceId === task.workspaceId && !d.data().deletedAt && d.data().status === wanted)
      .map((d) => d.id);
    return { groupKey: campaignId, postIds: ids.length ? ids : live.map(([id]) => id) };
  }
  const ids = live.map(([id]) => id).sort();
  return { groupKey: ids[0], postIds: ids };
}

async function accountLabels(accountIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(accountIds)].filter(Boolean);
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const db = getAdminDb();
  const snaps = await db.getAll(...ids.map((id) => db.collection('social_accounts').doc(id)));
  for (const s of snaps) {
    if (!s.exists) continue;
    const d = s.data() as Json;
    const handle = typeof d.accountHandle === 'string' && d.accountHandle ? d.accountHandle : null;
    const name = typeof d.accountName === 'string' && d.accountName ? d.accountName : null;
    out.set(s.id, handle ? (handle.startsWith('@') ? handle : `@${handle}`) : (name ?? 'account'));
  }
  return out;
}

const platformName = (platform: string) => getPlatformSpecs(platform)?.displayName || platform;

/** Every post the message names, as it is now. A post that is gone reads as discarded. */
async function postsForSlack(workspaceId: string, postIds: string[]): Promise<PostForSlack[]> {
  const posts = await readPosts(postIds);
  const labels = await accountLabels([...posts.values()].map((d) => String(d.accountId ?? '')));
  return postIds.map((id) => {
    const data = posts.get(id);
    if (!data || data.deletedAt || data.workspaceId !== workspaceId) {
      return { id, platform: '', platformName: 'Post', account: '', status: 'deleted', text: '', mediaCount: 0, needsMedia: false, scheduledFor: null, publishedUrl: null, error: null, editUrl: null };
    }
    const p = serializePost(id, data);
    const platform = p.platform ?? '';
    return {
      id,
      platform,
      platformName: platform ? platformName(platform) : 'Post',
      account: labels.get(p.accountId ?? '') ?? '',
      status: p.status,
      text: p.text,
      mediaCount: p.mediaUrls.length,
      needsMedia: platform ? isMediaRequired(platform) : false,
      scheduledFor: p.scheduledFor,
      publishedUrl: p.publishedUrl,
      error: p.error ? (p.error.advice ?? p.error.message) : null,
      editUrl: composeUrl(workspaceId, id, null, appUrl()),
    };
  });
}

async function workspaceName(workspaceId: string): Promise<string> {
  const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
  const name = snap.data()?.name;
  return typeof name === 'string' && name ? name : 'Antwork';
}

/** The message's text and blocks, drawn from the posts (or account) as they are now. */
export async function renderMessage(
  messageId: string,
  msg: Pick<SlackMessageDoc, 'workspaceId' | 'kind' | 'postIds' | 'accountId' | 'lastAction'>,
  interactive: boolean,
): Promise<{ text: string; blocks: unknown[]; resolved: boolean }> {
  const posts = await postsForSlack(msg.workspaceId, msg.postIds);
  let account: { platformName: string; account: string } | undefined;
  if (msg.accountId) {
    const snap = await getAdminDb().collection('social_accounts').doc(msg.accountId).get();
    const d = (snap.data() ?? {}) as Json;
    const labels = await accountLabels([msg.accountId]);
    account = { platformName: platformName(String(d.platform ?? '')), account: labels.get(msg.accountId) ?? 'account' };
  }
  const base = `${appUrl()}/workspace/${msg.workspaceId}`;
  const input = {
    kind: msg.kind,
    messageId,
    posts,
    account,
    interactive,
    lastAction: msg.lastAction,
    workspaceName: await workspaceName(msg.workspaceId),
    workspaceUrl: `${base}/posts`,
    connectionsUrl: `${base}/connections`,
  };
  const status = ACTIONABLE_STATUS[msg.kind];
  return {
    text: messageText(input),
    blocks: messageBlocks(input),
    resolved: !status || !posts.some((p) => p.status === status),
  };
}

// ── Delivery (the Cloud Task) ───────────────────────────────────────────────

export interface SlackDeliveryResult {
  retry: boolean;
  outcome: 'posted' | 'updated' | 'skipped' | 'failed';
}

export const slackMessageId = (workspaceId: string, kind: SlackMessageKind, groupKey: string) =>
  `${workspaceId}__${kind}__${groupKey}`.replace(/\//g, '_');

const messages = () => getAdminDb().collection(SLACK_MESSAGES_COLLECTION);

/**
 * Claim the message for this group. `post` when nothing open stands for it
 * (none yet, or the last one is dealt with); `update` when one is still open
 * (a second task for the same campaign, a post that failed again); `skip`
 * when another task is posting it right now, or an account was just posted.
 */
async function claim(id: string, doc: SlackMessageDoc): Promise<'post' | 'update' | 'skip'> {
  const db = getAdminDb();
  const ref = messages().doc(id);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists ? (snap.data() as SlackMessageDoc) : null;
    if (existing) {
      if (existing.state === 'posting') return 'skip';
      if (doc.kind === 'reconnect') {
        if (Date.now() - existing.postedAt.toMillis() < RECONNECT_REPEAT_MS) return 'skip';
      } else if (existing.state === 'open') {
        // Fold in posts this task adds (a campaign's late sibling).
        const postIds = [...new Set([...existing.postIds, ...doc.postIds])];
        if (postIds.length !== existing.postIds.length) tx.update(ref, { postIds });
        return existing.channel && existing.ts ? 'update' : 'skip';
      }
    }
    tx.set(ref, doc);
    return 'post';
  });
}

/** `attempt` is 1-based: Cloud Tasks' retry count + 1. */
export async function deliverSlack(task: SlackTask, attempt: number): Promise<SlackDeliveryResult> {
  const conn = await readSlackConnection(task.workspaceId);
  if (!conn || conn.status !== 'active' || !(conn.events ?? []).includes(EVENT_FOR_KIND[task.kind])) {
    return { retry: false, outcome: 'skipped' };
  }

  let groupKey: string;
  let postIds: string[] = [];
  if (task.kind === 'reconnect') {
    if (!task.accountId) return { retry: false, outcome: 'skipped' };
    groupKey = task.accountId;
  } else {
    const group = await postsForTask(task);
    // Already sent from the chat, published, discarded: nothing to say.
    if (!group) return { retry: false, outcome: 'skipped' };
    groupKey = group.groupKey;
    postIds = group.postIds;
  }

  const id = slackMessageId(task.workspaceId, task.kind, groupKey);
  const msg: SlackMessageDoc = {
    workspaceId: task.workspaceId,
    kind: task.kind,
    postIds,
    accountId: task.accountId ?? null,
    channel: null,
    ts: null,
    state: 'posting',
    lastAction: null,
    postedAt: Timestamp.now(),
  };
  const claimed = await claim(id, msg);
  if (claimed === 'skip') return { retry: false, outcome: 'skipped' };

  try {
    if (claimed === 'update') {
      await refreshMessage(id, conn);
      return { retry: false, outcome: 'updated' };
    }
    const rendered = await renderMessage(id, msg, conn.kind === 'app');
    const where = await postToConnection(conn, { text: rendered.text, blocks: rendered.blocks });
    await messages().doc(id).update({
      channel: where?.channel ?? null,
      ts: where?.ts ?? null,
      state: rendered.resolved ? 'resolved' : 'open',
      postedAt: Timestamp.now(),
    });
    await getAdminDb()
      .collection(SLACK_CONNECTIONS_COLLECTION)
      .doc(task.workspaceId)
      .update({ lastPostedAt: Timestamp.now(), lastError: null, failingSince: null });
    log.info('slack delivery', { event: 'slack_delivery', workspaceId: task.workspaceId, kind: task.kind, attempt, ok: true });
    return { retry: false, outcome: 'posted' };
  } catch (err) {
    // error-reporting: log-only — Slack's refusal or outage is recorded on the
    // connection by `recordFailure`; anything else is rethrown to the route's
    // `serverErrorResponse`. A failed post gives the claim back, so the retry
    // (or the next event) can post it.
    if (claimed === 'post') {
      await messages()
        .doc(id)
        .delete()
        // error-reporting: log-only — a claim left behind only means this group's next event updates instead of posting.
        .catch(() => undefined);
    }
    if (!(err instanceof SlackError)) throw err;
    return recordFailure(task, conn, err, attempt);
  }
}

/**
 * Slack refused or did not answer. Retried on the queue's backoff while it
 * can help; otherwise recorded on the connection, which is switched off on a
 * fatal error (the app was removed, the channel archived) or after a day of
 * failing. Slack's outage is a product outcome, never an `$exception`.
 */
async function recordFailure(task: SlackTask, conn: SlackConnectionDoc, err: SlackError, attempt: number): Promise<SlackDeliveryResult> {
  const final = !err.retryable || attempt >= MAX_DELIVERY_ATTEMPTS;
  log.warn('slack delivery', { event: 'slack_delivery', workspaceId: task.workspaceId, kind: task.kind, attempt, ok: false, final, code: err.code });
  if (!final) return { retry: true, outcome: 'failed' };

  const now = Timestamp.now();
  const failingSince = conn.failingSince ?? now;
  const disable = FATAL_SLACK_ERRORS.has(err.code) || now.toMillis() - failingSince.toMillis() >= DISABLE_AFTER_MS;
  await getAdminDb()
    .collection(SLACK_CONNECTIONS_COLLECTION)
    .doc(task.workspaceId)
    .update({
      lastError: disable ? `Turned off: ${err.message}` : err.message,
      failingSince,
      ...(disable ? { status: 'disabled' } : {}),
      updatedAt: now,
    });
  if (disable) {
    forgetSlackConnection(task.workspaceId);
    const owner = (await getAdminDb().collection('workspaces').doc(task.workspaceId).get()).data()?.ownerId;
    if (typeof owner === 'string' && owner) {
      await captureServer(owner, EVENTS.SLACK_CONNECTION_DISABLED, { workspace_id: task.workspaceId, kind: conn.kind, code: err.code });
    }
  }
  return { retry: false, outcome: 'failed' };
}

// ── Keeping a posted message true ───────────────────────────────────────────

/** Redraw a posted message from its posts as they are now (app connections only). */
export async function refreshMessage(messageId: string, conn: SlackConnectionDoc, lastAction?: string): Promise<void> {
  const ref = messages().doc(messageId);
  const snap = await ref.get();
  if (!snap.exists) return;
  const msg = snap.data() as SlackMessageDoc;
  if (!msg.channel || !msg.ts || conn.kind !== 'app') return;
  const token = openSlackSecret(conn.secretSealed);
  if (!token) return;
  const shown = { ...msg, lastAction: lastAction ?? msg.lastAction };
  const rendered = await renderMessage(messageId, shown, true);
  await slackApi('chat.update', token, { channel: msg.channel, ts: msg.ts, text: rendered.text, blocks: rendered.blocks });
  await ref.update({ state: rendered.resolved ? 'resolved' : 'open', ...(lastAction ? { lastAction } : {}) });
}

/**
 * A post changed state outside Slack (scheduled or published from the chat,
 * the app or the API): redraw the open messages that name it, so their
 * buttons go away. Best effort and never throws, like `queueSlack`.
 */
export async function syncSlackForPost(postId: string, workspaceId: string | null | undefined): Promise<void> {
  if (!workspaceId) return;
  try {
    const listens = await slackListening(workspaceId);
    if (!listens || listens.kind !== 'app') return;
    // Single-field array-contains: no composite index; the rest is filtered here.
    const snap = await messages().where('postIds', 'array-contains', postId).limit(10).get();
    const open = snap.docs.filter((d) => {
      const m = d.data() as SlackMessageDoc;
      return m.workspaceId === workspaceId && m.state === 'open' && m.channel && m.ts;
    });
    if (!open.length) return;
    const conn = await readSlackConnection(workspaceId);
    if (!conn || conn.status !== 'active') return;
    for (const d of open) await refreshMessage(d.id, conn);
  } catch (error) {
    // error-reporting: log-only — a stale Slack message is cosmetic; its buttons re-check the post before acting.
    log.warn('slack sync failed', { event: 'slack_sync_failed', workspaceId, postId, error: describeFetchError(error) });
  }
}
