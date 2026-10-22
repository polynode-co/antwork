import { getAdminDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import type { SocialAccount } from '@/types/database';
import { BLUESKY_ENTRYWAY, isSessionDead, jwtExpiry, refreshSession, type BlueskySession } from './api';

/**
 * Bluesky sessions.
 *
 * Two JWTs from `createSession`: an access token that lives about two hours
 * and a refresh token that lives for months. `refreshSession` takes the refresh
 * token as its bearer and ROTATES it, so both come back new and both must be
 * written, or the next refresh presents a token the PDS has already retired.
 *
 * What the account document holds, and why:
 *   accessToken   the access JWT
 *   refreshToken  the refresh JWT
 *   expiresAt     when the REFRESH JWT dies. Not the access token's two hours:
 *                 the health check and the Reconnect badge read `expiresAt` as
 *                 "when does this connection end", and judged on two hours a
 *                 working account would read `expired` every night. The
 *                 access token's own expiry is read off its `exp` claim.
 *   pdsUrl        the account's PDS, where every authenticated call goes.
 *
 * The app password is never stored. A refresh that fails with ExpiredToken or
 * InvalidToken can only be fixed by the user signing in again.
 */

/** Refresh when the access token has less than this left. */
const ACCESS_REFRESH_MARGIN_MS = 5 * 60 * 1000;

/** If a refresh JWT carries no readable `exp`, assume the PDS default. */
const DEFAULT_REFRESH_LIFETIME_MS = 60 * 24 * 60 * 60 * 1000;

export function refreshExpiryFor(refreshJwt: string, now = Date.now()): Date {
  return jwtExpiry(refreshJwt) ?? new Date(now + DEFAULT_REFRESH_LIFETIME_MS);
}

/** Does the access token need a refresh before it is used? */
export function isBlueskyAccessExpired(account: Pick<SocialAccount, 'accessToken'>, now = Date.now()): boolean {
  const exp = jwtExpiry(account.accessToken);
  // Unknown expiry: refresh. It costs one call and it is never wrong.
  return !exp || exp.getTime() - now <= ACCESS_REFRESH_MARGIN_MS;
}

/** The PDS for this account; bsky.social for a document written without one. */
export function pdsUrlFor(account: Pick<SocialAccount, 'pdsUrl'>): string {
  return account.pdsUrl || BLUESKY_ENTRYWAY;
}

/** The Firestore fields a fresh session writes. Shared with the connect route. */
export function sessionTokenFields(session: Pick<BlueskySession, 'accessJwt' | 'refreshJwt'>, now = Date.now()) {
  return {
    accessToken: session.accessJwt,
    refreshToken: session.refreshJwt,
    expiresAt: Timestamp.fromDate(refreshExpiryFor(session.refreshJwt, now)),
  };
}

/**
 * Rotate the session and persist both new tokens. Returns the new access JWT.
 *
 * The signature every refresh function has (`token-refresh-service`'s
 * `REFRESH_FUNCTIONS`, `post-fetchers.getRefreshFn`), so the nightly cron,
 * the publish path and the readers all go through here.
 */
export async function refreshBlueskyToken(account: SocialAccount): Promise<string> {
  if (!account.refreshToken) {
    throw new Error('No Bluesky refresh token available. Please reconnect your Bluesky account.');
  }

  let session: BlueskySession;
  try {
    session = await refreshSession(pdsUrlFor(account), account.refreshToken);
  } catch (error) {
    // error-reporting: log-only — a dead session is the user's to fix: the
    // account is flagged and the refresh cron counts it as `rejected`
    if (isSessionDead(error)) {
      // Flag, do not dismantle: `isActive: false` would hide the account from
      // the Connections page, which holds the only Reconnect button. See the
      // same rule in `token-refresh-service`.
      await getAdminDb().collection('social_accounts').doc(account.id).update({
        tokenHealthStatus: 'needs_reconnection',
        lastHealthCheckAt: Timestamp.now(),
      });
      // "Please reconnect" is the string `refreshTokenWithRetry` and the
      // refresh cron read as non-retryable, which is what makes this a
      // `rejected` outcome and a `social_account_token_expired` event. The
      // "(401)" is what `parsePlatformError` reads as an auth failure, so a
      // publish answers 410 and says "reconnect" rather than blaming the copy.
      const code = (error as { code?: string }).code ?? 'ExpiredToken';
      throw new Error(
        `Bluesky session token expired and could not be refreshed (401): ${code}. Please reconnect your Bluesky account in Settings > Social Connections.`,
      );
    }
    throw error;
  }

  const fields = sessionTokenFields(session);
  await getAdminDb()
    .collection('social_accounts')
    .doc(account.id)
    .update({
      ...fields,
      // The handle can change on Bluesky at any time; the DID cannot.
      ...(session.handle ? { accountHandle: session.handle } : {}),
      isActive: true,
      lastSyncAt: Timestamp.now(),
    });

  account.accessToken = session.accessJwt;
  account.refreshToken = session.refreshJwt;
  account.expiresAt = fields.expiresAt.toDate();
  if (session.handle) account.accountHandle = session.handle;
  return session.accessJwt;
}

/** An access token good for the next few minutes, refreshing first if needed. */
export async function getBlueskyAccessToken(account: SocialAccount): Promise<string> {
  if (account.accessToken && !isBlueskyAccessExpired(account)) return account.accessToken;
  return refreshBlueskyToken(account);
}

/**
 * Run `call` with a fresh token, refreshing once and retrying if the PDS says
 * the access token expired anyway (clock skew, a revoked session).
 */
export async function withBlueskySession<T>(
  account: SocialAccount,
  call: (accessToken: string) => Promise<T>,
): Promise<T> {
  const token = await getBlueskyAccessToken(account);
  try {
    return await call(token);
  } catch (error) {
    // error-reporting: log-only — an expired access token is refreshed and the
    // call retried once; anything else rethrows to the caller, which owns it
    if (!isSessionDead(error)) throw error;
    return call(await refreshBlueskyToken(account));
  }
}
