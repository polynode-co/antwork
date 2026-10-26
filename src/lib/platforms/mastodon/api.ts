import net from 'node:net';
import { SsrfError, assertPublicUrl } from '@/lib/ssrf-safe-fetch';
import type { SocialAccount } from '@/types/database';

/**
 * Mastodon over plain `fetch` (docs.joinmastodon.org).
 *
 * Every account lives on its own server, so the host of every call is one a
 * user typed. That makes each call an SSRF sink with a bearer token attached,
 * the same problem as Bluesky's PDS: the origin is checked through
 * `assertPublicUrl` on EVERY call, not only at connect, because DNS for a
 * user's host can change after we checked it. Redirects are refused rather
 * than followed: no Mastodon API answers with one, and following it would
 * carry the token to a host we never checked.
 */

/** Mastodon's own default, and the limit drafts are held to. */
export const MASTODON_DEFAULT_MAX_CHARACTERS = 500;

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * A non-2xx answer from a Mastodon server: `{ "error": "..." }`.
 *
 * The status sits in parentheses in the message because `parsePlatformError`
 * reads it from there, and the publish route treats a 401 as "reconnect".
 */
export class MastodonApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly path: string,
    detail: string,
    public readonly body?: unknown,
  ) {
    super(`Mastodon ${path} failed (${status}): ${detail}`);
    this.name = 'MastodonApiError';
  }
}

/**
 * A server name as typed, as an https origin, or null.
 *
 * Takes `mastodon.social`, `https://mastodon.social/`, `@me@mastodon.social`
 * or a profile URL. Refuses anything that is not a public DNS name: an IP
 * literal, `localhost`, a single label, a port, credentials. Name resolution
 * is checked separately (`assertMastodonOrigin`), since it needs the network.
 */
export function normalizeInstance(raw: string | null | undefined): string | null {
  let value = (raw ?? '').trim().toLowerCase();
  if (!value || value.length > 300) return null;
  // `@name@server` or `name@server`: the server is after the last @.
  if (!value.includes('://') && value.includes('@')) value = value.slice(value.lastIndexOf('@') + 1);
  if (!value.includes('://')) value = `https://${value}`;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    // error-reporting: log-only — an unparseable server name is the user's
    // typo, answered with null
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, '');
  if (!host || host.length > 253) return null;
  if (net.isIP(host) || host.startsWith('[')) return null;
  if (!host.includes('.')) return null;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (!/^[a-z0-9.-]+$/.test(host) || host.split('.').some((label) => !label || label.length > 63)) return null;
  return `https://${host}`;
}

/** The host of an instance origin: `https://mastodon.social` → `mastodon.social`. */
export function instanceHost(origin: string): string {
  return new URL(origin).hostname;
}

/** Refuse an origin that resolves to a private address. Returns the origin. */
export async function assertMastodonOrigin(origin: string): Promise<string> {
  const parsed = await assertPublicUrl(origin);
  return parsed.origin;
}

export interface MastodonRequest {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  token?: string;
  params?: Record<string, string | string[] | undefined>;
  json?: unknown;
  form?: Record<string, string>;
  body?: FormData;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface MastodonResponse<T> {
  status: number;
  data: T;
}

/** One API call, with its status. Throws `MastodonApiError` for any non-2xx. */
export async function mastodonRequest<T>(
  origin: string,
  path: string,
  opts: MastodonRequest = {},
): Promise<MastodonResponse<T>> {
  const base = await assertMastodonOrigin(origin);
  const url = new URL(path, base);
  for (const [key, value] of Object.entries(opts.params ?? {})) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, v);
  }

  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers ?? {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = new URLSearchParams(opts.form).toString();
  } else if (opts.body) {
    body = opts.body;
  }

  const res = await fetch(url, {
    method: opts.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });

  if (res.status >= 300 && res.status < 400) {
    throw new SsrfError(`Mastodon ${path} answered a redirect (${res.status}); not followed`);
  }

  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // error-reporting: log-only — a non-JSON body is an empty success or an
      // error page; the status check below decides which
      parsed = undefined;
    }
  }

  if (!res.ok) {
    const err = (parsed ?? {}) as { error?: string; error_description?: string };
    const detail = (err.error_description || err.error || text || res.statusText || '').slice(0, 300);
    throw new MastodonApiError(res.status, url.pathname, detail, parsed);
  }
  return { status: res.status, data: (parsed ?? {}) as T };
}

/** `mastodonRequest`, body only. */
export async function mastodon<T>(origin: string, path: string, opts: MastodonRequest = {}): Promise<T> {
  return (await mastodonRequest<T>(origin, path, opts)).data;
}

/** A 401 from the server: the token was revoked, or the app removed. */
export function isTokenRevoked(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  // Brand-free: `instanceof` is not trusted across server chunks.
  return (error as Partial<MastodonApiError>).status === 401 || /^Mastodon \S+ failed \(401\)/.test(error.message);
}

/* -------------------------------------------------------------------------- */
/* Instance                                                                    */
/* -------------------------------------------------------------------------- */

export interface InstanceInfo {
  origin: string;
  host: string;
  title: string;
  version: string;
  maxCharacters: number;
}

interface InstanceV2 {
  domain?: string;
  title?: string;
  version?: string;
  configuration?: { statuses?: { max_characters?: unknown } };
}

interface InstanceV1 {
  uri?: string;
  title?: string;
  version?: string;
  configuration?: { statuses?: { max_characters?: unknown } };
  max_toot_chars?: unknown;
}

function asLimit(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 1_000_000 ? value : null;
}

/**
 * What the server says it is: `GET /api/v2/instance` (Mastodon 4.0+), falling
 * back to `/api/v1/instance` for 3.x servers. Throws `MastodonApiError` when
 * neither answers like a Mastodon server, so a random website is refused.
 */
export async function readInstance(origin: string): Promise<InstanceInfo> {
  const host = instanceHost(origin);
  try {
    const v2 = await mastodon<InstanceV2>(origin, '/api/v2/instance', { timeoutMs: 10_000 });
    if (typeof v2.version === 'string' && (v2.domain || v2.configuration)) {
      return {
        origin,
        host,
        title: v2.title || host,
        version: v2.version,
        maxCharacters: asLimit(v2.configuration?.statuses?.max_characters) ?? MASTODON_DEFAULT_MAX_CHARACTERS,
      };
    }
  } catch (error) {
    // error-reporting: log-only — a 3.x server has no v2 endpoint; v1 below
    // answers for it, and the throw after it covers a server that is neither
    if (error instanceof SsrfError) throw error;
  }

  const v1 = await mastodon<InstanceV1>(origin, '/api/v1/instance', { timeoutMs: 10_000 });
  if (typeof v1.version !== 'string' || !v1.uri) {
    throw new MastodonApiError(404, '/api/v1/instance', 'not a Mastodon server');
  }
  return {
    origin,
    host,
    title: v1.title || host,
    version: v1.version,
    maxCharacters:
      asLimit(v1.configuration?.statuses?.max_characters) ?? asLimit(v1.max_toot_chars) ?? MASTODON_DEFAULT_MAX_CHARACTERS,
  };
}

/* -------------------------------------------------------------------------- */
/* Accounts                                                                    */
/* -------------------------------------------------------------------------- */

export interface MastodonAccount {
  id: string;
  username: string;
  acct: string;
  display_name?: string;
  avatar?: string;
  avatar_static?: string;
  url?: string;
  followers_count?: number;
}

export function verifyCredentials(origin: string, token: string): Promise<MastodonAccount> {
  return mastodon<MastodonAccount>(origin, '/api/v1/accounts/verify_credentials', { token, timeoutMs: 10_000 });
}

/** `<host>:<id>`: a numeric account id is only unique on its own server. */
export function accountKey(host: string, id: string): string {
  return `${host}:${id}`;
}

/** The server's own account id, out of `accountKey`. */
export function remoteAccountId(account: Pick<SocialAccount, 'accountId'>): string {
  const i = account.accountId.lastIndexOf(':');
  return i >= 0 ? account.accountId.slice(i + 1) : account.accountId;
}

/** Where the account's API calls go. Throws when the document has none. */
export function instanceUrlFor(account: Pick<SocialAccount, 'instanceUrl' | 'id'>): string {
  if (!account.instanceUrl) throw new Error(`Mastodon account ${account.id} has no instanceUrl (400)`);
  return account.instanceUrl;
}

/** The account's token. A missing one is a reconnect, so it reads as a 401. */
export function tokenFor(account: Pick<SocialAccount, 'accessToken' | 'id'>): string {
  if (!account.accessToken) throw new MastodonApiError(401, 'token', `account ${account.id} has no access token`);
  return account.accessToken;
}
