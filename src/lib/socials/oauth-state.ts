import crypto from 'crypto';

/**
 * Signed OAuth `state` for the social-connect flow.
 *
 * The `state` round-trips through the provider (LinkedIn, X, Meta, …) and
 * comes back to our callback, which once trusted it as plain
 * base64 JSON. That let anyone drive a provider's public authorize URL with
 * our client_id and a hand-made `state` naming any `userId`/`workspaceId`,
 * then hand the resulting real code to our callback — binding a freshly
 * connected social account to a victim's workspace without ever passing the
 * connect route's auth. Signing the state closes that: the callback writes
 * only for a state WE minted, and only while it is fresh.
 *
 * HMAC-SHA256 over `oauth-state:<b64url(json)>`, sharing `MCP_CONNECT_SECRET`
 * with the MCP connect token. The `oauth-state:` prefix is domain separation,
 * so a signature from one path can never be replayed as the other.
 */

// 30 minutes, not 15. Instagram's login can take a while (two-factor,
// switching a personal account to Business), and on 2026-10-11 one came back
// after 25 minutes to a refused state and a generic failure. It still ties the
// grant to a state we minted; it only waits longer for the person.
export const STATE_TTL_SECONDS = 30 * 60;
const DOMAIN = 'oauth-state:';

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToBuffer(s: string): Buffer {
  const pad = (4 - (s.length % 4)) % 4;
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

/**
 * Sign a state payload. Returns null when no secret is configured, so the
 * caller fails closed rather than minting an unsigned state.
 */
export function signConnectState(payload: Record<string, unknown>): string | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  const body = { ...payload, exp: Math.floor(Date.now() / 1000) + STATE_TTL_SECONDS };
  const payloadB64 = b64url(Buffer.from(JSON.stringify(body), 'utf-8'));
  const sig = crypto.createHmac('sha256', secret).update(DOMAIN + payloadB64).digest();
  return `${payloadB64}.${b64url(sig)}`;
}

/**
 * Verify and decode a signed state. Returns null for anything we did not
 * sign, a tampered payload, or an expired one — the callback treats null as
 * "refuse and redirect to an error", never as "fall back to trusting it".
 */
export function verifyConnectState<T = Record<string, unknown>>(raw: string | null | undefined): T | null {
  const decoded = decodeConnectState(raw);
  return decoded && !decoded.expired ? (decoded.claims as T) : null;
}

/**
 * The claims of a state we DID sign that has since expired, or null for
 * anything else (unsigned, tampered, unparseable, or still fresh).
 *
 * Only for telling the user what happened and putting them back where they
 * were: a stale state is never honoured for a write, because `verifyConnectState`
 * still refuses it.
 */
export function readExpiredConnectState(
  raw: string | null | undefined
): { workspaceId?: string; userId?: string } | null {
  const decoded = decodeConnectState(raw);
  if (!decoded || !decoded.expired) return null;
  const { workspaceId, userId } = decoded.claims as { workspaceId?: unknown; userId?: unknown };
  return {
    workspaceId: typeof workspaceId === 'string' ? workspaceId : undefined,
    userId: typeof userId === 'string' ? userId : undefined,
  };
}

/**
 * Who a signed state belongs to, expired or not, for attribution only: the
 * provider-error branch of a callback (the user pressed Cancel on Instagram)
 * needs the workspace and user to record the outcome and send them back to
 * Connections, but grants nothing. The signature is still checked. Null for
 * anything not signed by us.
 */
export function readConnectStateOwner(
  raw: string | null | undefined
): { workspaceId?: string; userId?: string; loginType?: string; creatorReadsAccountId?: string } | null {
  const decoded = decodeConnectState(raw);
  if (!decoded) return null;
  const { workspaceId, userId, loginType, creatorReads, reauthAccountId } = decoded.claims as {
    workspaceId?: unknown;
    userId?: unknown;
    loginType?: unknown;
    creatorReads?: unknown;
    reauthAccountId?: unknown;
  };
  return {
    workspaceId: typeof workspaceId === 'string' && workspaceId ? workspaceId : undefined,
    userId: typeof userId === 'string' && userId ? userId : undefined,
    // The Meta flow the connect signed (Facebook's split), so a decline or an
    // expired state still says which dialog it came back from.
    loginType: typeof loginType === 'string' && loginType ? loginType : undefined,
    // The Instagram account a "Reconnect with Facebook login" was for, so a
    // decline can offer that same reconnect again.
    creatorReadsAccountId:
      creatorReads === true && typeof reauthAccountId === 'string' && reauthAccountId ? reauthAccountId : undefined,
  };
}

function decodeConnectState(
  raw: string | null | undefined
): { claims: Record<string, unknown>; expired: boolean } | null {
  if (!raw) return null;
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;

  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1) return null;
  const payloadB64 = raw.slice(0, dot);
  const sigB64 = raw.slice(dot + 1);

  const expected = crypto.createHmac('sha256', secret).update(DOMAIN + payloadB64).digest();
  let provided: Buffer;
  try {
    provided = b64urlToBuffer(sigB64);
  } catch {
    // error-reporting: log-only — a malformed signature is the check working.
    return null;
  }
  if (expected.length !== provided.length) return null;
  if (!crypto.timingSafeEqual(expected, provided)) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(b64urlToBuffer(payloadB64).toString('utf-8'));
  } catch {
    // error-reporting: log-only — an unparseable payload is a refused state.
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  const exp = (claims as Record<string, unknown>).exp;
  if (typeof exp !== 'number') return null;

  return { claims: claims as Record<string, unknown>, expired: exp < Math.floor(Date.now() / 1000) };
}
