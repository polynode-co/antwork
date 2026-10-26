// Verifies short-lived HMAC tokens minted by the MCP server's
// app/mcp/connect_token.py. Used by MCP-initiated browser flows
// (social-connect) so they can authenticate without a Firebase session.
//
// Token format: `<payload-b64url>.<sig-b64url>`
//   payload: compact JSON `{"uid": str, "wid": str, "intent": str, "exp": unix_seconds}`
//   sig:     HMAC-SHA256(payload-b64url) using MCP_CONNECT_SECRET
//
// Returns the verified claims or null. Never throws — callers should treat a
// null result as "not authenticated via MCP" and fall back to their existing
// auth path. Pass `expectedIntent` to require a specific intent; it defaults
// to "social-connect" so the existing connect routes keep working with
// tokens minted before the `intent` claim was introduced.

import crypto from 'crypto';

export type McpConnectIntent = 'social-connect';

export interface McpConnectClaims {
  uid: string;
  wid: string;
  intent: McpConnectIntent;
  exp: number;
}

function b64urlToBuffer(s: string): Buffer {
  // Restore standard base64 padding before decoding.
  const pad = (4 - (s.length % 4)) % 4;
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

export function verifyMcpConnectToken(
  token: string | null | undefined,
  expectedIntent: McpConnectIntent = 'social-connect',
): McpConnectClaims | null {
  if (!token) return null;

  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;

  const dot = token.indexOf('.');
  if (dot <= 0 || dot === token.length - 1) return null;
  const payloadB64 = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);

  const expected = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  let provided: Buffer;
  try {
    provided = b64urlToBuffer(sigB64);
  } catch {
    // error-reporting: log-only — the credential is attacker-controlled;
    // rejecting it is the check working
    return null;
  }
  // Constant-time comparison; lengths must match for timingSafeEqual.
  if (expected.length !== provided.length) return null;
  if (!crypto.timingSafeEqual(expected, provided)) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(b64urlToBuffer(payloadB64).toString('utf-8'));
  } catch {
    // error-reporting: log-only — the credential is attacker-controlled;
    // rejecting it is the check working
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  const c = claims as Record<string, unknown>;
  if (typeof c.uid !== 'string' || typeof c.wid !== 'string' || typeof c.exp !== 'number') {
    return null;
  }
  if (c.exp < Math.floor(Date.now() / 1000)) return null;

  // Tokens minted before the `intent` claim existed are treated as
  // social-connect; that's the only flow they were ever issued for.
  const intent: McpConnectIntent = 'social-connect';
  if (intent !== expectedIntent) return null;

  return { uid: c.uid, wid: c.wid, intent, exp: c.exp };
}

/**
 * How long a connect link works: Python `SOCIAL_CONNECT_TTL`. The link sits in
 * a chat or an email while the user reads, switches tabs, or goes to make
 * their Instagram a Professional account first.
 */
export const SOCIAL_CONNECT_TTL_SECONDS = 900;

function b64url(buffer: Buffer): string {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * `json.dumps(payload, separators=(",", ":"))`, byte for byte: Python escapes
 * every character above U+007F as `\uXXXX` (lowercase hex, surrogate pairs
 * for astral ones), which `JSON.stringify` does not.
 */
function pythonCompactJson(value: Record<string, unknown>): string {
  return JSON.stringify(value).replace(/[\u0080-\uffff]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/**
 * Sign a `social-connect` claim: the TypeScript twin of Python
 * `mint_connect_token` (`agent-service/app/mcp/connect_token.py`), producing
 * the identical token for the same inputs and clock, so either side's links
 * pass `verifyMcpConnectToken`. `connect-token-fixture.test.ts` and
 * `tests/mcp/test_connect_token_fixture.py` hold both to one fixture.
 *
 * Throws when `MCP_CONNECT_SECRET` is unset, as the Python one does: a link
 * that cannot verify is worse than an error.
 */
export function mintConnectToken(
  userId: string,
  workspaceId: string,
  options: { ttlSeconds?: number; nowMs?: number; secret?: string } = {},
): string {
  const secret = options.secret ?? process.env.MCP_CONNECT_SECRET;
  if (!secret) throw new Error('MCP_CONNECT_SECRET is not configured; cannot mint MCP-flow tokens.');
  const exp = Math.floor((options.nowMs ?? Date.now()) / 1000) + (options.ttlSeconds ?? SOCIAL_CONNECT_TTL_SECONDS);
  // Key order is the token's: uid, wid, intent, exp.
  const payloadB64 = b64url(
    Buffer.from(pythonCompactJson({ uid: userId, wid: workspaceId, intent: 'social-connect', exp }), 'utf-8'),
  );
  const sig = crypto.createHmac('sha256', secret).update(payloadB64).digest();
  return `${payloadB64}.${b64url(sig)}`;
}
