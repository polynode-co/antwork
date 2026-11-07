/**
 * Discord channel webhooks (discord.com/developers/docs/resources/webhook).
 *
 * A webhook URL is `https://discord.com/api/webhooks/<id>/<token>`, and the
 * token half is the whole credential: anyone holding it can post to the
 * channel. So:
 *
 *   - the user's URL is only ever PARSED, never fetched. Every request goes to
 *     `DISCORD_API` built from the parsed id and token, so a URL that names any
 *     other host (an SSRF probe, a lookalike domain) cannot reach the network;
 *   - the token is stored as the account's `accessToken`, the field every
 *     reader already treats as a secret (`public-account.ts` drops it, the
 *     agent's account reads never select it), and never logged.
 */

/** The one host Antwork sends webhook requests to, whatever host the URL named. */
export const DISCORD_API = 'https://discord.com/api/v10';

/** Discord's error codes we act on (discord.com/developers/docs/topics/opcodes-and-status-codes). */
export const DISCORD_UNKNOWN_WEBHOOK = 10015;
export const DISCORD_UNKNOWN_MESSAGE = 10008;
export const DISCORD_REQUEST_TOO_LARGE = 40005;

/**
 * The webhook URL shapes Discord hands out: the stable, canary and PTB
 * clients, and the legacy discordapp.com domain, with or without an API
 * version. Nothing else: no other host, no port, no userinfo, no query or
 * fragment (`?thread_id=` would post somewhere the user did not connect).
 */
const WEBHOOK_URL =
  /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api(?:\/v\d{1,2})?\/webhooks\/(\d{15,25})\/([A-Za-z0-9_-]{30,100})\/?$/;

export interface WebhookCredentials {
  id: string;
  token: string;
}

/** The id and token of a pasted webhook URL, or null when it is not one. */
export function parseWebhookUrl(raw: string): WebhookCredentials | null {
  const match = WEBHOOK_URL.exec(raw.trim());
  if (!match) return null;
  return { id: match[1], token: match[2] };
}

/** The canonical endpoint for a webhook. The token is in it: never log this. */
export function webhookEndpoint({ id, token }: WebhookCredentials): string {
  return `${DISCORD_API}/webhooks/${encodeURIComponent(id)}/${encodeURIComponent(token)}`;
}

/** What `GET /webhooks/{id}/{token}` answers (no auth beyond the token). */
export interface DiscordWebhook {
  id: string;
  /** 1 = incoming. Channel-follower (2) and application (3) webhooks cannot be executed with a token. */
  type: number;
  name: string | null;
  avatar: string | null;
  channel_id: string;
  guild_id?: string | null;
}

/** A message as `POST …?wait=true` returns it; only what we keep. */
export interface DiscordMessage {
  id: string;
  channel_id: string;
}

export class DiscordApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: number | undefined,
    message: string,
  ) {
    // "(status)" is what `parsePlatformError` reads the status code from.
    super(`Discord API error (${status})${code ? ` [${code}]` : ''}: ${message}`);
    this.name = 'DiscordApiError';
  }
}

const DEFAULT_TIMEOUT_MS = 15_000;

async function discordRequest<T>(
  url: string,
  init: RequestInit & { timeoutMs?: number },
): Promise<T | null> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...rest } = init;
  const res = await fetch(url, {
    ...rest,
    // Discord does not redirect API calls; a redirect is refused rather than
    // followed somewhere else with the token in the path.
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 204) return null;
  const text = await res.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    // error-reporting: log-only — a non-JSON body (an edge proxy's HTML page)
    // is reported through the status below
    body = null;
  }
  if (!res.ok) {
    const b = (body ?? {}) as { code?: number; message?: string; retry_after?: number };
    const detail = b.message || text.slice(0, 200) || res.statusText;
    const retry = res.status === 429 && b.retry_after ? ` (retry after ${b.retry_after}s)` : '';
    throw new DiscordApiError(res.status, b.code, `${detail}${retry}`);
  }
  return body as T;
}

/** Read a webhook: proves the token works and names the channel it posts to. */
export async function getWebhook(creds: WebhookCredentials, timeoutMs = 8_000): Promise<DiscordWebhook> {
  const hook = await discordRequest<DiscordWebhook>(webhookEndpoint(creds), { method: 'GET', timeoutMs });
  if (!hook?.id || !hook.channel_id) throw new DiscordApiError(502, undefined, 'webhook answer had no id or channel');
  return hook;
}

/**
 * Is the connection still there? False only for Discord's own "this webhook
 * is gone" (deleted, or its token reset): 401 or 404. A 5xx, a rate limit or a
 * network failure says nothing about the webhook, so it reads as alive; the
 * next publish finds out.
 */
export async function isWebhookAlive(creds: WebhookCredentials): Promise<boolean> {
  try {
    await getWebhook(creds);
    return true;
  } catch (error) {
    // error-reporting: log-only — the health check's probe; only a definite
    // "gone" answer changes the account
    if (error instanceof DiscordApiError) return !(error.status === 401 || error.status === 404);
    return true;
  }
}

/** A deleted message is a done delete. */
export function isUnknownMessage(error: unknown): boolean {
  return error instanceof DiscordApiError && error.status === 404 && error.code === DISCORD_UNKNOWN_MESSAGE;
}

/** The webhook was deleted, or its token regenerated: only a reconnect fixes it. */
export function isWebhookGone(error: unknown): boolean {
  return (
    error instanceof DiscordApiError &&
    (error.status === 401 || (error.status === 404 && error.code !== DISCORD_UNKNOWN_MESSAGE))
  );
}

export interface DiscordAttachment {
  filename: string;
  contentType: string;
  buffer: Buffer;
}

/**
 * The JSON half of an execute request. `allowed_mentions.parse = []` so a
 * post that contains "@everyone", "@here" or a role mention never pings
 * anyone: the copy is written by an AI assistant, and a ping to a whole server
 * is not something to do by accident.
 */
export function buildExecutePayload(content: string, attachments: Pick<DiscordAttachment, 'filename'>[]) {
  return {
    content,
    allowed_mentions: { parse: [] as string[] },
    ...(attachments.length
      ? { attachments: attachments.map((a, i) => ({ id: i, filename: a.filename })) }
      : {}),
  };
}

/**
 * Post a message: `POST /webhooks/{id}/{token}?wait=true`, so Discord answers
 * with the created message (its id is what delete and the link need) instead
 * of a bare 204. With attachments it is multipart: `payload_json` plus
 * `files[n]`, each referenced by index from `attachments`.
 */
export async function executeWebhook(
  creds: WebhookCredentials,
  content: string,
  attachments: DiscordAttachment[] = [],
): Promise<DiscordMessage> {
  const url = `${webhookEndpoint(creds)}?wait=true`;
  const payload = buildExecutePayload(content, attachments);
  let init: RequestInit & { timeoutMs?: number };
  if (attachments.length) {
    const form = new FormData();
    form.append('payload_json', JSON.stringify(payload));
    attachments.forEach((a, i) => {
      form.append(`files[${i}]`, new Blob([new Uint8Array(a.buffer)], { type: a.contentType }), a.filename);
    });
    init = { method: 'POST', body: form, timeoutMs: 120_000 };
  } else {
    init = {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    };
  }
  const message = await discordRequest<DiscordMessage>(url, init);
  if (!message?.id) throw new DiscordApiError(502, undefined, 'message answer had no id');
  return message;
}

/** `DELETE /webhooks/{id}/{token}/messages/{message_id}`; only the webhook's own messages. */
export async function deleteWebhookMessage(creds: WebhookCredentials, messageId: string): Promise<void> {
  await discordRequest(`${webhookEndpoint(creds)}/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
}

/**
 * `PATCH /webhooks/{id}/{token}/messages/{message_id}`: change the content of
 * one of the webhook's own messages. Mentions stay inert, as when it was sent.
 */
export async function editWebhookMessage(creds: WebhookCredentials, messageId: string, content: string): Promise<void> {
  await discordRequest(`${webhookEndpoint(creds)}/messages/${encodeURIComponent(messageId)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
}

/** `https://discord.com/channels/<guild>/<channel>/<message>`; null without a server id. */
export function messageUrl(guildId: string | undefined | null, channelId: string | undefined | null, messageId: string): string | null {
  if (!guildId || !channelId || !messageId) return null;
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`;
}

/** The webhook's avatar on Discord's CDN, if it has one. */
export function webhookAvatarUrl(hook: Pick<DiscordWebhook, 'id' | 'avatar'>): string | null {
  return hook.avatar ? `https://cdn.discordapp.com/avatars/${hook.id}/${hook.avatar}.png?size=256` : null;
}
