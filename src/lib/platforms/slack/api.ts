import { SlackError, appUrl, slackApi } from '@/lib/slack/api';
import type { SocialAccount } from '@/types/database';

/**
 * Slack as a publishing platform: one channel of one Slack workspace is one
 * Antwork account, and posts go out as the person who connected it, with
 * their user token (`xoxp-…`), never as the Antwork bot.
 *
 * Not the notifications feature (`src/lib/slack/`), which posts Antwork's own
 * messages to a workspace's channel as the bot. The two share the Slack app
 * (its client id and secret) and the Web API helper, nothing else.
 */

/** What the person grants: post and upload as themselves, list their channels, read back a file's share. */
export const SLACK_PUBLISH_USER_SCOPES = ['chat:write', 'files:write', 'files:read', 'channels:read', 'groups:read'] as const;

/** The consent's redirect, also in the app's redirect URLs (docs/slack-app-manifest.yml). */
export function slackPublishRedirectUri(): string {
  return `${appUrl()}/api/socials/slack/callback`;
}

/**
 * Slack's answers that mean the token is gone: revoked (the person removed
 * the app, or left the workspace), deactivated, or never valid. Only a new
 * consent brings it back.
 */
export const SLACK_DEAD_TOKEN_CODES = new Set([
  'token_revoked',
  'token_expired',
  'invalid_auth',
  'not_authed',
  'account_inactive',
  'user_removed_from_team',
  'team_disabled',
]);

/** A permission the token lacks: a reconnect grants it. */
const SLACK_PERMISSION_CODES = new Set(['missing_scope', 'not_allowed_token_type', 'no_permission', 'team_access_not_granted', 'access_denied', 'ekm_access_denied']);

/** Refusals about the post or the channel: no retry or reconnect changes them. */
const SLACK_REFUSAL_CODES = new Set([
  'channel_not_found',
  'not_in_channel',
  'is_archived',
  'posting_to_channel_denied',
  'restricted_action',
  'restricted_action_read_only_channel',
  'restricted_action_thread_only_channel',
  'restricted_action_non_threadable_channel',
  'msg_too_long',
  'no_text',
  'file_type_not_allowed',
  'file_uploads_disabled',
  'file_uploads_except_images_disabled',
  'file_upload_size_restricted',
  'storage_limit_reached',
  'user_is_external_guest',
  'invalid_blocks',
]);

const TRANSIENT_CODES = new Set(['ratelimited', 'internal_error', 'fatal_error', 'service_unavailable', 'request_timeout', 'network']);

/**
 * The HTTP-like status a Slack error code reads as, so the publish route and
 * `parsePlatformError` (which read `(NNN)` off the message) treat it as they
 * treat every other platform: 401 a reconnect, 403 a permission (reconnect),
 * 400 a permanent refusal, 429/503 a retry. Slack answers HTTP 200 with
 * `ok: false` for all of these, so the status is ours. Undefined for a code
 * we do not know, which then reaches Error Tracking as unrecognised.
 */
export function slackStatusFor(code: string): number | undefined {
  if (SLACK_DEAD_TOKEN_CODES.has(code)) return 401;
  if (SLACK_PERMISSION_CODES.has(code)) return 403;
  if (SLACK_REFUSAL_CODES.has(code)) return 400;
  if (code === 'ratelimited') return 429;
  if (TRANSIENT_CODES.has(code) || /^http_5\d\d$/.test(code)) return 503;
  return undefined;
}

/** A Slack failure worded for the publish and delete routes: `Slack <method> failed (401): token_revoked`. */
export class SlackPublishError extends Error {
  constructor(
    readonly method: string,
    readonly code: string,
  ) {
    const status = slackStatusFor(code);
    super(`Slack ${method} failed${status ? ` (${status})` : ''}: ${code}`);
    this.name = 'SlackPublishError';
  }
}

/** `slackApi` with the user's token, any Slack error rethrown as a `SlackPublishError`. */
export async function callSlack<T extends { ok: boolean; [k: string]: unknown }>(
  method: string,
  token: string,
  body: Record<string, unknown>,
): Promise<T> {
  try {
    return await slackApi<T>(method, token, body);
  } catch (error) {
    // error-reporting: log-only — reworded for the caller, which records or reports it
    if (error instanceof SlackError) throw new SlackPublishError(method, error.code);
    throw error;
  }
}

/** The token on the account, or a dead-connection error the publish route reads as a reconnect. */
export function slackTokenFor(account: Pick<SocialAccount, 'accessToken'>): string {
  if (!account.accessToken) throw new SlackPublishError('auth', 'not_authed');
  return account.accessToken;
}

export interface SlackIdentity {
  userId: string;
  teamId: string;
  teamName: string;
  /** `https://acme.slack.com/` */
  teamUrl: string;
}

/** `auth.test`: who the token is and which workspace it belongs to. */
export async function slackIdentity(token: string): Promise<SlackIdentity> {
  const res = await callSlack<{ ok: boolean; user_id?: string; team_id?: string; team?: string; url?: string }>('auth.test', token, {});
  return {
    userId: res.user_id ?? '',
    teamId: res.team_id ?? '',
    teamName: res.team ?? '',
    teamUrl: res.url ?? '',
  };
}

export interface SlackChannel {
  id: string;
  name: string;
  isPrivate: boolean;
}

/** Pages read from `users.conversations` at most: 1000 channels is more than one person posts to. */
const MAX_CHANNEL_PAGES = 5;

/**
 * The public and private channels the person is a member of, by name, not
 * archived. `users.conversations` lists only the caller's own memberships,
 * which is the set they can post to as themselves.
 */
export async function listMemberChannels(token: string): Promise<SlackChannel[]> {
  const channels: SlackChannel[] = [];
  let cursor = '';
  for (let page = 0; page < MAX_CHANNEL_PAGES; page++) {
    const res = await callSlack<{
      ok: boolean;
      channels?: { id: string; name?: string; is_private?: boolean; is_archived?: boolean }[];
      response_metadata?: { next_cursor?: string };
    }>('users.conversations', token, {
      types: 'public_channel,private_channel',
      exclude_archived: true,
      limit: 200,
      ...(cursor ? { cursor } : {}),
    });
    for (const c of res.channels ?? []) {
      if (c.is_archived || !c.id) continue;
      channels.push({ id: c.id, name: c.name || c.id, isPrivate: !!c.is_private });
    }
    cursor = res.response_metadata?.next_cursor ?? '';
    if (!cursor) break;
  }
  return channels.sort((a, b) => a.name.localeCompare(b.name));
}

/** `#general · Acme`: how a connected channel is named everywhere in Antwork. */
export function slackAccountName(channelName: string, teamName: string | null | undefined): string {
  const channel = `#${channelName.replace(/^#/, '')}`;
  return teamName ? `${channel} · ${teamName}` : channel;
}

/**
 * A published post's id: the message `ts`, then the ids of any files Antwork
 * uploaded with it, `1730700000.123456|F1,F2`. The ts can be empty when Slack
 * had not finished sharing the files by the time we asked; delete then removes
 * the files alone.
 */
export function encodeSlackPostId(ts: string, fileIds: string[] = []): string {
  return fileIds.length > 0 ? `${ts}|${fileIds.join(',')}` : ts;
}

export function decodeSlackPostId(postId: string): { ts: string; fileIds: string[] } {
  const [ts = '', files = ''] = postId.split('|');
  return { ts, fileIds: files.split(',').filter(Boolean) };
}

/**
 * The message's link, built without a call: Slack's permalinks are
 * `<team url>archives/<channel>/p<ts without the dot>`. Null without a ts or
 * the team's URL (an account from before it was stored).
 */
export function slackMessageUrl(
  account: Pick<SocialAccount, 'accountId' | 'slackTeamUrl'>,
  postId: string,
): string | null {
  const { ts } = decodeSlackPostId(postId);
  const base = account.slackTeamUrl?.replace(/\/+$/, '');
  if (!ts || !base || !/^https:\/\/[a-z0-9.-]+\.slack\.com$/i.test(base)) return null;
  return `${base}/archives/${account.accountId}/p${ts.replace('.', '')}`;
}
