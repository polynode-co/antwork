import crypto from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';
import { MastodonApiError, instanceHost, mastodon } from './api';

/**
 * Mastodon's OAuth: one client per server, registered by us on first use.
 *
 * There is no developer portal: every server is its own authorization server,
 * and an app exists on it once `POST /api/v1/apps` has been called there. So
 * the first person to connect an account on `example.social` registers
 * Antwork on `example.social`, and everyone after them reuses that client.
 * The `{client_id, client_secret}` is cached in `mastodon_apps/<host>`,
 * server-only (firestore.rules denies every client read and write).
 */

export const MASTODON_SCOPES = 'read write:statuses write:media';
export const MASTODON_APPS_COLLECTION = 'mastodon_apps';
const CLIENT_NAME = 'Antwork';
const WEBSITE = 'https://antwork.io';

export function mastodonRedirectUri(): string {
  return `${(process.env.APP_URL || '').replace(/\/+$/, '')}/api/socials/mastodon/callback`;
}

export interface MastodonAppCredentials {
  host: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: string;
}

interface RegisteredApp {
  client_id?: string;
  client_secret?: string;
}

/**
 * The cached client for this server, registering one when there is none, or
 * when the cached one was made for another callback URL or other scopes.
 *
 * Two people connecting the same new server at once can both register. The
 * write is a `create`, so the first one stored wins and the other's
 * registration is dropped unused; both then use the stored client. That is
 * why the callback reads the client back from Firestore instead of trusting
 * the one it registered.
 */
export async function getOrRegisterApp(origin: string): Promise<MastodonAppCredentials> {
  const host = instanceHost(origin);
  const redirectUri = mastodonRedirectUri();
  const ref = getAdminDb().collection(MASTODON_APPS_COLLECTION).doc(host);

  const cached = await ref.get();
  const data = cached.exists ? (cached.data() as Partial<MastodonAppCredentials>) : null;
  if (data?.clientId && data.clientSecret && data.redirectUri === redirectUri && data.scopes === MASTODON_SCOPES) {
    return data as MastodonAppCredentials;
  }

  const registered = await mastodon<RegisteredApp>(origin, '/api/v1/apps', {
    form: {
      client_name: CLIENT_NAME,
      redirect_uris: redirectUri,
      scopes: MASTODON_SCOPES,
      website: WEBSITE,
    },
    timeoutMs: 10_000,
  });
  if (!registered.client_id || !registered.client_secret) {
    throw new MastodonApiError(502, '/api/v1/apps', 'no client credentials in the answer');
  }

  const credentials: MastodonAppCredentials = {
    host,
    clientId: registered.client_id,
    clientSecret: registered.client_secret,
    redirectUri,
    scopes: MASTODON_SCOPES,
  };
  const record = { ...credentials, createdAt: new Date() };

  if (data) {
    // Stale (another callback URL or scope set): replace it.
    await ref.set(record);
    return credentials;
  }
  try {
    await ref.create(record);
    return credentials;
  } catch (error) {
    // error-reporting: log-only — ALREADY_EXISTS is the race in the doc
    // comment: someone else's client was stored first, and it is the one used
    const winner = await ref.get();
    const stored = winner.data() as MastodonAppCredentials | undefined;
    if (stored?.clientId && stored.clientSecret) return stored;
    throw error;
  }
}

/** The stored client for a server, or null. The callback's half of the cache. */
export async function readStoredApp(host: string): Promise<MastodonAppCredentials | null> {
  const snap = await getAdminDb().collection(MASTODON_APPS_COLLECTION).doc(host).get();
  const data = snap.exists ? (snap.data() as Partial<MastodonAppCredentials>) : null;
  return data?.clientId && data.clientSecret ? (data as MastodonAppCredentials) : null;
}

/**
 * Forget a server's client, after it refused it (`invalid_client`): an admin
 * removed the app, or the server was reset. The next connect registers anew.
 */
export async function forgetStoredApp(host: string): Promise<void> {
  await getAdminDb().collection(MASTODON_APPS_COLLECTION).doc(host).delete();
}

/**
 * Whether the server takes PKCE: Mastodon 4.3+ publishes RFC 8414 metadata at
 * `/.well-known/oauth-authorization-server` with `S256` in
 * `code_challenge_methods_supported`. An older server has no metadata, and
 * gets a plain authorization-code flow (with our client secret).
 */
export async function supportsPkce(origin: string): Promise<boolean> {
  try {
    const meta = await mastodon<{ code_challenge_methods_supported?: unknown }>(
      origin,
      '/.well-known/oauth-authorization-server',
      { timeoutMs: 8_000 },
    );
    const methods = meta.code_challenge_methods_supported;
    return Array.isArray(methods) && methods.includes('S256');
  } catch {
    // error-reporting: log-only — no metadata means a pre-4.3 server, which
    // is answered by the plain flow
    return false;
  }
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function newPkcePair(): { verifier: string; challenge: string } {
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

export function buildAuthorizeUrl(input: {
  origin: string;
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge?: string;
}): string {
  const url = new URL('/oauth/authorize', input.origin);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('scope', MASTODON_SCOPES);
  url.searchParams.set('state', input.state);
  if (input.codeChallenge) {
    url.searchParams.set('code_challenge', input.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
  }
  return url.toString();
}

/**
 * `POST /oauth/token`, authorization_code. Mastodon tokens do not expire and
 * come with no refresh token: the token lives until the user revokes it.
 */
export async function exchangeCode(input: {
  origin: string;
  app: MastodonAppCredentials;
  code: string;
  codeVerifier?: string;
}): Promise<{ accessToken: string; scope?: string }> {
  const form: Record<string, string> = {
    grant_type: 'authorization_code',
    client_id: input.app.clientId,
    client_secret: input.app.clientSecret,
    redirect_uri: input.app.redirectUri,
    code: input.code,
    scope: MASTODON_SCOPES,
  };
  if (input.codeVerifier) form.code_verifier = input.codeVerifier;
  const res = await mastodon<{ access_token?: string; scope?: string }>(input.origin, '/oauth/token', {
    form,
    timeoutMs: 15_000,
  });
  if (!res.access_token) throw new MastodonApiError(502, '/oauth/token', 'no access_token in the answer');
  return { accessToken: res.access_token, scope: res.scope };
}
