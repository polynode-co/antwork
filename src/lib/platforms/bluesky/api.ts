import { assertPublicUrl, ssrfSafeFetch } from '@/lib/ssrf-safe-fetch';

/**
 * Bluesky (AT Protocol) over plain `fetch`.
 *
 * No `@atproto/api`: we use eight XRPC methods, and the SDK brings a lexicon
 * bundle and its own session manager that would fight the one in `token.ts`,
 * which has to persist every rotated refresh token to Firestore.
 *
 * Three hosts are involved, and which one a call goes to matters:
 *   - the account's PDS (`pdsUrl`, stored on the account) for everything that
 *     needs the session: createSession, refreshSession, createRecord,
 *     deleteRecord, uploadBlob, getServiceAuth;
 *   - the public AppView for reads anyone can make: getPosts, getProfile,
 *     getAuthorFeed, resolveHandle. No token, no rate limit on our session;
 *   - the video service for uploadVideo / getJobStatus.
 */

export const BLUESKY_ENTRYWAY = 'https://bsky.social';
export const BLUESKY_PUBLIC_APPVIEW = 'https://public.api.bsky.app';
export const BLUESKY_VIDEO_SERVICE = 'https://video.bsky.app';
const PLC_DIRECTORY = 'https://plc.directory';

const DEFAULT_TIMEOUT_MS = 20_000;

/**
 * An XRPC error response: `{ error: 'ExpiredToken', message: '...' }`.
 *
 * The message carries the HTTP status in parentheses because
 * `parsePlatformError` reads the status out of the message text, and the
 * publish route classifies 401 as "reconnect".
 */
export class BlueskyApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string | undefined,
    public readonly method: string,
    detail: string,
    /** The parsed error body, for the callers that read more than `error`. */
    public readonly body?: unknown,
  ) {
    super(`Bluesky ${method} failed (${status})${code ? ` ${code}` : ''}: ${detail}`);
    this.name = 'BlueskyApiError';
  }
}

/** The session errors no retry can fix: the user has to sign in again. */
export function isSessionDead(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const e = error as Partial<BlueskyApiError>;
  if (e.code === 'ExpiredToken' || e.code === 'InvalidToken' || e.code === 'AccountTakedown') return true;
  // Brand-free fallback: see `isPreflightRejection` for why `instanceof`
  // cannot be trusted across server chunks.
  return /\b(ExpiredToken|InvalidToken)\b/.test(error.message);
}

interface XrpcOptions {
  method?: 'GET' | 'POST';
  token?: string;
  params?: Record<string, string | string[] | undefined>;
  json?: unknown;
  body?: Buffer | Uint8Array;
  /** A body streamed with its exact size, e.g. a video read from storage (#2929). */
  stream?: { body: ReadableStream<Uint8Array>; size: number };
  contentType?: string;
  timeoutMs?: number;
  /** Extra request headers, e.g. `atproto-proxy` to name the AppView a PDS forwards to. */
  headers?: Record<string, string>;
}

/** One XRPC call. Throws `BlueskyApiError` for any non-2xx. */
export async function xrpc<T>(service: string, nsid: string, opts: XrpcOptions = {}): Promise<T> {
  const url = new URL(`/xrpc/${nsid}`, service);
  for (const [key, value] of Object.entries(opts.params ?? {})) {
    if (value === undefined) continue;
    for (const v of Array.isArray(value) ? value : [value]) url.searchParams.append(key, v);
  }

  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.body) {
    headers['Content-Type'] = opts.contentType ?? 'application/octet-stream';
    body = new Uint8Array(opts.body);
  } else if (opts.stream) {
    headers['Content-Type'] = opts.contentType ?? 'application/octet-stream';
    headers['Content-Length'] = String(opts.stream.size);
    body = opts.stream.body;
  }

  const res = await fetch(url, {
    method: opts.method ?? (body ? 'POST' : 'GET'),
    headers,
    body,
    signal: AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    // Node's fetch needs this for a streamed body.
    ...(opts.stream ? { duplex: 'half' } : {}),
  } as RequestInit);

  const text = await res.text();
  let parsed: unknown = undefined;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      // error-reporting: log-only — a non-JSON body is either an empty success
      // or an error page; the status check below decides which
      parsed = undefined;
    }
  }

  if (!res.ok) {
    const err = (parsed ?? {}) as { error?: string; message?: string };
    throw new BlueskyApiError(res.status, err.error, nsid, (err.message || text || res.statusText).slice(0, 300), parsed);
  }
  return (parsed ?? {}) as T;
}

/* -------------------------------------------------------------------------- */
/* Identity                                                                    */
/* -------------------------------------------------------------------------- */

/** A handle as typed: no leading `@`, no whitespace, lower-case. */
export function normalizeIdentifier(raw: string): string {
  return raw.trim().replace(/^@/, '').toLowerCase();
}

export function isEmailIdentifier(identifier: string): boolean {
  return identifier.includes('@');
}

/** Handle to DID through the public AppView. Null when it does not resolve. */
export async function resolveHandle(handle: string): Promise<string | null> {
  try {
    const res = await xrpc<{ did?: string }>(BLUESKY_PUBLIC_APPVIEW, 'com.atproto.identity.resolveHandle', {
      params: { handle },
      timeoutMs: 8_000,
    });
    return typeof res.did === 'string' && res.did.startsWith('did:') ? res.did : null;
  } catch {
    // error-reporting: log-only — an unresolvable handle is an answer, not a
    // fault: the caller skips the mention or tells the user the handle is wrong
    return null;
  }
}

interface DidDocument {
  service?: Array<{ id?: string; type?: string; serviceEndpoint?: unknown }>;
}

/** The PDS endpoint a DID document names, or null. */
export function pdsFromDidDoc(doc: unknown): string | null {
  const services = (doc as DidDocument | null)?.service;
  if (!Array.isArray(services)) return null;
  const pds = services.find(
    (s) => (s.id === '#atproto_pds' || s.id?.endsWith('#atproto_pds')) && s.type === 'AtprotoPersonalDataServer',
  );
  return typeof pds?.serviceEndpoint === 'string' ? pds.serviceEndpoint.replace(/\/+$/, '') : null;
}

/**
 * DID to PDS. `did:plc` asks the PLC directory; `did:web` asks the host
 * itself, through the SSRF guard, because that host is whatever the user says
 * it is.
 */
export async function resolvePds(did: string): Promise<string | null> {
  let doc: unknown;
  if (did.startsWith('did:plc:')) {
    const res = await fetch(`${PLC_DIRECTORY}/${encodeURIComponent(did)}`, {
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) return null;
    doc = await res.json();
  } else if (did.startsWith('did:web:')) {
    const host = decodeURIComponent(did.slice('did:web:'.length).split(':')[0]);
    const res = await ssrfSafeFetch(`https://${host}/.well-known/did.json`, { maxBytes: 64 * 1024, timeoutMs: 8_000 });
    if (!res.ok) return null;
    doc = JSON.parse(res.body.toString('utf-8'));
  } else {
    return null;
  }
  return pdsFromDidDoc(doc);
}

/**
 * Where to sign in for this identifier.
 *
 * A handle resolves to its own PDS, so a self-hosted account works. An email
 * cannot be resolved, so it signs in at bsky.social, which is where almost
 * every email login lives; the session's own DID document then names the real
 * PDS for every later call.
 */
export async function serviceForIdentifier(identifier: string): Promise<string> {
  if (isEmailIdentifier(identifier)) return BLUESKY_ENTRYWAY;
  const did = await resolveHandle(identifier);
  if (!did) return BLUESKY_ENTRYWAY;
  const pds = await resolvePds(did);
  return pds ?? BLUESKY_ENTRYWAY;
}

/** A PDS endpoint is only trusted once it is https on a public host. */
export async function assertUsablePds(pdsUrl: string): Promise<string> {
  const parsed = await assertPublicUrl(pdsUrl);
  return parsed.origin;
}

/* -------------------------------------------------------------------------- */
/* Sessions                                                                    */
/* -------------------------------------------------------------------------- */

export interface BlueskySession {
  did: string;
  handle: string;
  accessJwt: string;
  refreshJwt: string;
  didDoc?: unknown;
  email?: string;
  active?: boolean;
}

export function createSession(service: string, identifier: string, password: string): Promise<BlueskySession> {
  return xrpc<BlueskySession>(service, 'com.atproto.server.createSession', {
    json: { identifier, password },
  });
}

/** Takes the REFRESH token as bearer and rotates it: both tokens come back new. */
export function refreshSession(pdsUrl: string, refreshJwt: string): Promise<BlueskySession> {
  return xrpc<BlueskySession>(pdsUrl, 'com.atproto.server.refreshSession', {
    method: 'POST',
    token: refreshJwt,
  });
}

/**
 * The `exp` claim of a JWT, as a Date, or null. Read without verifying: we
 * only use it to decide when to refresh, and the PDS checks the signature.
 */
export function jwtExpiry(jwt: string | undefined | null): Date | null {
  if (!jwt) return null;
  const parts = jwt.split('.');
  if (parts.length < 2) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8')) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' ? new Date(payload.exp * 1000) : null;
  } catch {
    // error-reporting: log-only — an unreadable token is treated as one whose
    // expiry is unknown; the caller refreshes, and the PDS has the final word
    return null;
  }
}
