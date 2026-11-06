/**
 * Reading a Telegram channel reference the way people type or paste it.
 *
 * Pure and browser-safe: the connect form imports it to tell the user, as
 * they type, whether Antwork can read what they entered, and the callback
 * route applies the same rules before asking Telegram. Kept apart from
 * `api.ts`, which holds the bot token calls and must not reach the browser.
 */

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

/**
 * Telegram's "add this bot to a channel as administrator" deep link
 * (core.telegram.org/api/links#bot-links, `startchannel` + `admin`).
 * Telegram opens a channel picker with these rights already ticked, so the
 * user never hunts for Administrators > Add Admin. Null for a malformed name.
 */
export function addBotToChannelUrl(botUsername: string): string | null {
  const name = botUsername.trim().replace(/^@/, '');
  if (!/^[a-z][a-z0-9_]{3,31}$/i.test(name)) return null;
  return `https://t.me/${name}?startchannel&admin=post_messages+delete_messages`;
}
