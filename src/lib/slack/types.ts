import type { Timestamp } from 'firebase-admin/firestore';

/**
 * Slack: Antwork posts a workspace's drafts, posts waiting for approval,
 * failed publishes and accounts that need reconnecting to one Slack channel.
 *
 * Two ways in, one per workspace (`slack_connections/{workspaceId}`):
 *
 * - **The Antwork Slack app** (`docs/slack-app-manifest.yml`, Add to Slack on
 *   the workspace's Slack page, channel picked on Slack's own page). Messages
 *   carry buttons (Publish now, Schedule, Discard, Approve, Retry) and
 *   `/antwork` answers with what is waiting. A click is checked against
 *   Slack's request signature and acts only for an Antwork member of the
 *   workspace, matched on the email Slack has for the clicker.
 * - **A pasted incoming webhook**: the same messages, with links instead of
 *   buttons. No Slack app needed.
 *
 * Shape: the lifecycle choke points (`webhooks/emit.ts`, `createPosts`,
 * `holdForApproval`) call `queueSlack`, which costs one cached read when the
 * workspace has no Slack and otherwise queues a Cloud Task on the webhooks
 * queue → `/api/internal/slack/deliver` → `deliverSlack`. Nothing is ever
 * sent inline from a publish.
 */

export const SLACK_CONNECTIONS_COLLECTION = 'slack_connections';
export const SLACK_MESSAGES_COLLECTION = 'slack_messages';

/** What a connection can be told about. Each is a switch on the Slack page. */
export const SLACK_EVENTS = ['drafts', 'approvals', 'failures', 'reconnects', 'published'] as const;
export type SlackEvent = (typeof SLACK_EVENTS)[number];

/** A new connection's switches: everything but "published", which is noise for most. */
export const DEFAULT_SLACK_EVENTS: SlackEvent[] = ['drafts', 'approvals', 'failures', 'reconnects'];

export function isSlackEvent(value: unknown): value is SlackEvent {
  return typeof value === 'string' && (SLACK_EVENTS as readonly string[]).includes(value);
}

/**
 * The app's bot scopes: posting (also to a public channel it was not invited
 * to), the channel picker, `/antwork`, and the clicker's email, which is how
 * a click is matched to an Antwork member.
 */
export const SLACK_SCOPES = [
  'chat:write',
  'chat:write.public',
  'commands',
  'incoming-webhook',
  'users:read',
  'users:read.email',
] as const;

/**
 * An AI's draft waits this long before it is posted, so a draft the user
 * sends from the chat straight away never reaches Slack: what arrives is
 * what was left waiting.
 */
export const DRAFT_DELAY_SECONDS = 5 * 60;

/** An account that needs reconnecting is posted at most this often. */
export const RECONNECT_REPEAT_MS = 24 * 60 * 60_000;

/** A connection failing for this long is switched off. */
export const DISABLE_AFTER_MS = 24 * 60 * 60_000;

/** Slack errors after which retrying cannot help: the app was removed, the channel archived. */
export const FATAL_SLACK_ERRORS = new Set([
  'invalid_auth',
  'token_revoked',
  'account_inactive',
  'no_service',
  'no_team',
  'team_disabled',
  'channel_is_archived',
  'channel_not_found',
  'not_in_channel',
]);

export type SlackConnectionKind = 'app' | 'webhook';

export interface SlackConnectionDoc {
  workspaceId: string;
  kind: SlackConnectionKind;
  /** AES-GCM sealed bot token (app) or webhook URL (`crypto.ts`). */
  secretSealed: string;
  teamId: string | null;
  teamName: string | null;
  channelId: string | null;
  channelName: string | null;
  events: SlackEvent[];
  status: 'active' | 'disabled';
  lastError: string | null;
  failingSince: Timestamp | null;
  lastPostedAt: Timestamp | null;
  connectedBy: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

/** What the Slack page reads. Never the token or the webhook URL. */
export interface PublicSlackConnection {
  kind: SlackConnectionKind;
  teamName: string | null;
  channelName: string | null;
  events: SlackEvent[];
  status: 'active' | 'disabled';
  lastError: string | null;
  lastPostedAt: string | null;
  createdAt: string | null;
}

/**
 * The kinds of message. `drafts`, `approvals` and `failure` carry posts and
 * buttons; `reconnect` an account; `published` is a plain note.
 */
export type SlackMessageKind = 'drafts' | 'approvals' | 'failure' | 'reconnect' | 'published';

export const EVENT_FOR_KIND: Record<SlackMessageKind, SlackEvent> = {
  drafts: 'drafts',
  approvals: 'approvals',
  failure: 'failures',
  reconnect: 'reconnects',
  published: 'published',
};

/** The Cloud Task's body. */
export interface SlackTask {
  workspaceId: string;
  kind: SlackMessageKind;
  postIds?: string[];
  accountId?: string;
}

/**
 * One posted message (`slack_messages/{workspaceId}__{kind}__{groupKey}`).
 * The id is the dedup: several tasks for one campaign post one message, and a
 * message is posted again only once its posts are dealt with (`state`).
 */
export interface SlackMessageDoc {
  workspaceId: string;
  kind: SlackMessageKind;
  postIds: string[];
  accountId: string | null;
  /** Null for a webhook connection, which cannot update what it posted. */
  channel: string | null;
  ts: string | null;
  state: 'posting' | 'open' | 'resolved';
  /** The last thing done from Slack, shown under the message. */
  lastAction: string | null;
  postedAt: Timestamp;
}
