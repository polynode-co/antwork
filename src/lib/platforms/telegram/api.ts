/**
 * Telegram Bot API over plain `fetch` (core.telegram.org/bots/api).
 *
 * Telegram channels publish through ONE bot that Antwork owns. The user does
 * not hand us a token: they add our bot to their channel as an administrator
 * with "Post messages", and the account we store is the channel itself
 * (`accountId` = the chat id, `accountHandle` = its public @username, if any).
 * The bot token is a server secret, `TELEGRAM_BOT_TOKEN`, and never reaches a
 * Firestore document, a log line or the browser.
 *
 * Errors carry an HTTP-ish status in parentheses because `parsePlatformError`
 * reads it out of the message and the publish route classifies by it:
 *   - 401 means "this connection is dead": the route answers "reconnect" and
 *     flags the account at once. Telegram answers 403 when the bot was removed
 *     from the channel, and 400 when it is still in but lost its rights or the
 *     chat is gone; all of those are fixed only by the user re-adding the bot,
 *     so they are reported as 401. As 403 they only failed the post and left
 *     the account reading Healthy until the 03:00 check (live test,
 *     2026-10-24): the route keeps 403 unflagged because elsewhere it can mean
 *     a missing scope.
 *   - 401 from Telegram means OUR token was refused. That is a defect of ours,
 *     not of the user's connection, so the message carries no status: the
 *     account is not flagged, the task retries, and the publish route files it
 *     as an unrecognised failure for us to fix.
 */

export const TELEGRAM_API = 'https://api.telegram.org';
const DEFAULT_TIMEOUT_MS = 20_000;

export class TelegramApiError extends Error {
  constructor(
    /** Telegram's `error_code` (or the HTTP status when the body has none). */
    public readonly code: number,
    public readonly method: string,
    public readonly description: string,
    /** `parameters.retry_after` on a 429. */
    public readonly retryAfter?: number,
  ) {
    super(
      code === 401
        ? `Telegram ${method} failed: the server's bot token was refused (TELEGRAM_BOT_TOKEN)`
        : `Telegram ${method} failed (${reportedStatus(code, description)}): ${description}`,
    );
    this.name = 'TelegramApiError';
  }
}

/**
 * The bot was removed, demoted, or the chat is gone: things only the channel
 * owner can fix, by adding the bot back. Read from the description, which is
 * the only place Telegram says which of its 400s this is.
 */
export function isLostChannelAccess(description: string): boolean {
  const d = description.toLowerCase();
  return (
    d.includes('chat not found') ||
    d.includes('bot is not a member') ||
    d.includes('bot was kicked') ||
    d.includes('need administrator rights') ||
    d.includes('not enough rights') ||
    d.includes('have no rights to send') ||
    d.includes('chat_admin_required') ||
    d.includes('channel_private')
  );
}

function reportedStatus(code: number, description: string): number {
  if (code === 403) return 401;
  if (code === 400 && isLostChannelAccess(description)) return 401;
  return code;
}

/** The server's bot token. Throws (no status: our configuration) when unset. */
export function telegramBotToken(): string {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) throw new Error('Telegram is not configured on this server: TELEGRAM_BOT_TOKEN is unset');
  return token;
}

/** The bot's own user id: the part of the token before the colon. */
export function telegramBotId(token: string = telegramBotToken()): number {
  const id = Number(token.split(':')[0]);
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('TELEGRAM_BOT_TOKEN is not a bot token');
  return id;
}

/** `@antwork_bot`-style username for copy, from `TELEGRAM_BOT_USERNAME`. */
export function telegramBotUsername(): string | null {
  const name = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, '');
  return name || null;
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  error_code?: number;
  description?: string;
  parameters?: { retry_after?: number; migrate_to_chat_id?: number };
}

/**
 * One Bot API call. `params` goes as JSON; a `FormData` body goes as
 * multipart (file uploads). Throws `TelegramApiError` for `ok: false`.
 */
export async function callTelegram<T>(
  method: string,
  params: Record<string, unknown> | FormData,
  opts: { timeoutMs?: number } = {},
): Promise<T> {
  const token = telegramBotToken();
  const isForm = typeof FormData !== 'undefined' && params instanceof FormData;
  const res = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? (params as FormData) : JSON.stringify(params),
    signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });

  let body: TelegramResponse<T> | null = null;
  try {
    body = (await res.json()) as TelegramResponse<T>;
  } catch {
    // error-reporting: log-only — a non-JSON body (a proxy error page) is
    // answered by the status check below
    body = null;
  }

  if (!body?.ok) {
    const code = body?.error_code ?? (res.ok ? 502 : res.status);
    const description = (body?.description || res.statusText || 'no description').slice(0, 300);
    throw new TelegramApiError(code, method, description, body?.parameters?.retry_after);
  }
  return body.result as T;
}

/* -------------------------------------------------------------------------- */
/* Chats                                                                      */
/* -------------------------------------------------------------------------- */

export interface TelegramChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
  photo?: { small_file_id: string; big_file_id: string };
}

export interface TelegramChatMember {
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  can_post_messages?: boolean;
  can_delete_messages?: boolean;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  media_group_id?: string;
}

const USERNAME = /^[a-z][a-z0-9_]{3,31}$/i;
const NUMERIC_ID = /^-100\d{5,}$/;

/**
 * The channel as typed, as a Bot API `chat_id`: `@name` for a public channel,
 * the numeric `-100…` id for a private one.
 *
 * Takes what people actually paste: `name`, `@name`, `t.me/name`, a web
 * preview `t.me/s/name`, a post link `t.me/name/123`, `telegram.me` /
 * `telegram.dog`, and a Telegram Web address (`web.telegram.org/a/#-100…`,
 * or `/k/#-…`, which drops the `-100`). On 2026-10-29 a new user was refused
 * eight times in nine minutes and gave up. Null for anything else, including
 * an invite link (`t.me/+…`), which the Bot API cannot resolve;
 * `channelInputShape` says which.
 */
export function normalizeChannelRef(raw: string): string | null {
  const value = raw.trim().replace(/[?#]$/, '');

  const web = value.match(/web\.telegram\.org\/[a-z]\/#(@?[\w-]+)/i);
  if (web) return normalizeChannelRef(web[1]);

  const digits = value.replace(/[\s\u2212\u2013]/g, (c) => (c.trim() ? '-' : ''));
  if (NUMERIC_ID.test(digits)) return digits;
  // Telegram Web K shows a channel as `-<id>`; the Bot API wants `-100<id>`.
  // A copied id that lost its minus sign is the same channel.
  if (/^-\d{9,}$/.test(digits)) return `-100${digits.slice(1)}`;
  if (/^100\d{9,}$/.test(digits)) return `-${digits}`;

  const name = value
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.)?(t|telegram)\.(me|dog)\//i, '')
    .replace(/^s\//i, '')
    .replace(/[?#].*$/, '')
    .replace(/\/\d+\/?$/, '')
    .replace(/^@/, '')
    .replace(/\/+$/, '');
  return USERNAME.test(name) ? `@${name}` : null;
}

/**
 * What a refused channel input looks like, never the input itself: the
 * `input_shape` on `social_connect_failed`, and the error the form shows.
 */
export type ChannelInputShape = 'invite_link' | 'channel_title' | 'other_link' | 'other';

export function channelInputShape(raw: string): ChannelInputShape {
  const value = raw.trim();
  if (/(t|telegram)\.(me|dog)\/(\+|joinchat\/)/i.test(value) || /^\+[\w-]{10,}$/.test(value)) return 'invite_link';
  if (/^(https?:\/\/|www\.)/i.test(value) || /\.\w{2,}\//.test(value)) return 'other_link';
  if (/\s/.test(value) || /[^\x00-\x7f]/.test(value)) return 'channel_title';
  return 'other';
}

export function getChat(chatId: string | number): Promise<TelegramChat> {
  return callTelegram<TelegramChat>('getChat', { chat_id: chatId });
}

export function getChatMember(chatId: string | number, userId: number): Promise<TelegramChatMember> {
  return callTelegram<TelegramChatMember>('getChatMember', { chat_id: chatId, user_id: userId });
}

/** Why the bot cannot publish to a channel, as codes the connect form translates. */
export type ChannelAccessProblem = 'not_found' | 'not_channel' | 'bot_not_admin' | 'missing_post_right';

export type ChannelAccess =
  | { ok: true; chat: TelegramChat; member: TelegramChatMember }
  | { ok: false; problem: ChannelAccessProblem };

/**
 * Can our bot post to this channel? `getChat` (exists, is a channel), then
 * `getChatMember` for the bot itself (an administrator with
 * `can_post_messages`). Used by the connect callback and the nightly health
 * check. Telegram's own failures other than "not there" are rethrown.
 */
export async function checkChannelAccess(chatId: string | number): Promise<ChannelAccess> {
  let chat: TelegramChat;
  try {
    chat = await getChat(chatId);
  } catch (error) {
    // error-reporting: log-only — "chat not found" is the answer to the
    // question; anything else rethrows to the caller
    if (error instanceof TelegramApiError && (error.code === 400 || error.code === 403)) {
      return { ok: false, problem: 'not_found' };
    }
    throw error;
  }
  if (chat.type !== 'channel') return { ok: false, problem: 'not_channel' };

  let member: TelegramChatMember;
  try {
    member = await getChatMember(chat.id, telegramBotId());
  } catch (error) {
    // error-reporting: log-only — a bot that is not in the chat at all reads
    // as "not an admin", which is what the user has to fix
    if (error instanceof TelegramApiError && (error.code === 400 || error.code === 403)) {
      return { ok: false, problem: 'bot_not_admin' };
    }
    throw error;
  }
  if (member.status !== 'administrator' && member.status !== 'creator') {
    return { ok: false, problem: 'bot_not_admin' };
  }
  if (member.status === 'administrator' && member.can_post_messages !== true) {
    return { ok: false, problem: 'missing_post_right' };
  }
  return { ok: true, chat, member };
}

/* -------------------------------------------------------------------------- */
/* Post ids and URLs                                                          */
/* -------------------------------------------------------------------------- */

/**
 * The stored platform post id: the message ids, comma-separated. One for a
 * message, up to ten for a media group (each item of an album is its own
 * message, and deleting the post deletes all of them). The chat is the
 * account's `accountId`.
 */
export function encodeMessageIds(ids: number[]): string {
  return ids.join(',');
}

export function decodeMessageIds(postId: string): number[] {
  return postId
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n > 0);
}

/**
 * `https://t.me/<username>/<id>` for a public channel; for a private one,
 * `https://t.me/c/<id without -100>/<id>`, which opens for its members.
 */
export function telegramPostUrl(
  account: { accountHandle?: string | null; accountId?: string | null },
  postId: string,
): string | undefined {
  const [first] = decodeMessageIds(postId);
  if (!first) return undefined;
  const username = account.accountHandle?.replace(/^@/, '').trim();
  if (username) return `https://t.me/${username}/${first}`;
  const chat = String(account.accountId ?? '');
  if (chat.startsWith('-100')) return `https://t.me/c/${chat.slice(4)}/${first}`;
  return undefined;
}
