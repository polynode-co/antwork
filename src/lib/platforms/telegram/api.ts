/**
 * Telegram Bot API over plain `fetch` (core.telegram.org/bots/api).
 *
 * Telegram channels and groups publish through ONE bot that Antwork owns. The
 * user does not hand us a token: they add our bot to their channel as an
 * administrator with "Post messages", or to their group as a member that may
 * send messages, and the account we store is the chat itself (`accountId` =
 * the chat id, `accountHandle` = its public @username, if any).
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
    /** `parameters.migrate_to_chat_id`: a group Telegram upgraded to a supergroup, under its new id. */
    public readonly migrateToChatId?: number,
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
 * Methods that only read. A network failure on one of them is retried once,
 * then answered as a `TelegramApiError` (503): Telegram unreachable is their
 * side, not a defect of ours (one `fetch failed` on a channel check filed a
 * `$exception`; the user's retry seconds later connected). Sends are never retried here: the request may
 * have reached Telegram before the connection dropped, and a second one
 * would post twice.
 */
const READ_METHODS = new Set(['getChat', 'getChatMember', 'getChatAdministrators', 'getChatMemberCount', 'getMe', 'getFile']);
const NETWORK_RETRY_DELAY_MS = 500;

/** A failure before any HTTP answer: DNS, connect, reset (undici's `TypeError: fetch failed`). */
export function isNetworkFailure(error: unknown): boolean {
  return error instanceof TypeError && /fetch failed/i.test(error.message);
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
  const send = () =>
    fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
      method: 'POST',
      headers: isForm ? undefined : { 'Content-Type': 'application/json' },
      body: isForm ? (params as FormData) : JSON.stringify(params),
      signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

  let res: Response;
  try {
    res = await send();
  } catch (error) {
    // error-reporting: log-only — a network failure on a read is retried
    // below; anything else is rethrown to the caller, which reports it.
    if (!READ_METHODS.has(method) || !isNetworkFailure(error)) throw error;
    console.warn(`[telegram] ${method}: network failure, retrying once`);
    await new Promise((r) => setTimeout(r, NETWORK_RETRY_DELAY_MS));
    try {
      res = await send();
    } catch (again) {
      // error-reporting: log-only — Telegram unreachable twice, answered as
      // their 503 so callers treat it as a platform outage, not our defect.
      if (!isNetworkFailure(again)) throw again;
      throw new TelegramApiError(503, method, 'Telegram could not be reached');
    }
  }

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
    throw new TelegramApiError(code, method, description, body?.parameters?.retry_after, body?.parameters?.migrate_to_chat_id);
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
  /** On a `restricted` member of a group: whether it may still send messages. */
  can_send_messages?: boolean;
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  media_group_id?: string;
}

export { basicGroupIdFrom, channelInputShape, normalizeChannelRef, type ChannelInputShape } from './channel-ref';

export function getChat(chatId: string | number): Promise<TelegramChat> {
  return callTelegram<TelegramChat>('getChat', { chat_id: chatId });
}

export function getChatMember(chatId: string | number, userId: number): Promise<TelegramChatMember> {
  return callTelegram<TelegramChatMember>('getChatMember', { chat_id: chatId, user_id: userId });
}

/** Why the bot cannot publish to a chat, as codes the connect form translates. */
export type ChannelAccessProblem =
  | 'not_found'
  // A personal chat: there is no channel or group to post to.
  | 'not_channel'
  | 'bot_not_admin'
  | 'missing_post_right'
  // A group the bot is not (or no longer) a member of.
  | 'bot_not_member'
  // A group that restricts the bot from sending messages.
  | 'missing_send_right';

export type ChannelAccess =
  | { ok: true; chat: TelegramChat; member: TelegramChatMember }
  | { ok: false; problem: ChannelAccessProblem };

/** A group or supergroup, as opposed to a channel or a personal chat. */
export function isTelegramGroup(chat: Pick<TelegramChat, 'type'>): boolean {
  return chat.type === 'group' || chat.type === 'supergroup';
}

/**
 * Can our bot post to this chat? `getChat` (exists, is a channel or a group),
 * then `getChatMember` for the bot itself. In a channel it must be an
 * administrator with `can_post_messages`; in a group, any member Telegram lets
 * send messages (groups were added 2026-11-10).
 * A group Telegram upgraded to a supergroup answers under its new id, which
 * the returned `chat.id` carries. Used by the connect callback and the nightly
 * health check. Telegram's own failures other than "not there" are rethrown.
 */
export async function checkChannelAccess(chatId: string | number): Promise<ChannelAccess> {
  let chat: TelegramChat;
  try {
    chat = await getChat(chatId);
  } catch (error) {
    // error-reporting: log-only — "chat not found" is the answer to the
    // question, and an upgraded group is asked again under its new id;
    // anything else rethrows to the caller
    if (error instanceof TelegramApiError && error.migrateToChatId && String(error.migrateToChatId) !== String(chatId)) {
      return checkChannelAccess(error.migrateToChatId);
    }
    if (error instanceof TelegramApiError && (error.code === 400 || error.code === 403)) {
      return { ok: false, problem: 'not_found' };
    }
    throw error;
  }
  if (chat.type === 'private') return { ok: false, problem: 'not_channel' };
  const group = isTelegramGroup(chat);

  let member: TelegramChatMember;
  try {
    member = await getChatMember(chat.id, telegramBotId());
  } catch (error) {
    // error-reporting: log-only — a bot that is not in the chat at all reads
    // as "add the bot", which is what the user has to fix
    if (error instanceof TelegramApiError && (error.code === 400 || error.code === 403)) {
      return { ok: false, problem: group ? 'bot_not_member' : 'bot_not_admin' };
    }
    throw error;
  }

  if (group) {
    if (member.status === 'left' || member.status === 'kicked') return { ok: false, problem: 'bot_not_member' };
    if (member.status === 'restricted' && member.can_send_messages === false) {
      return { ok: false, problem: 'missing_send_right' };
    }
    return { ok: true, chat, member };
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
 * `https://t.me/<username>/<id>` for a public channel or group; for a private
 * channel or supergroup, `https://t.me/c/<id without -100>/<id>`, which opens
 * for its members. A basic group (no `-100`) has no message links.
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
