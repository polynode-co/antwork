// Verifies short-lived HMAC tokens minted by the MCP server's
// app/mcp/connect_token.py. Used by the social-connect routes so MCP-
// initiated flows can authenticate without a Firebase session.
//
// Token format: `<payload-b64url>.<sig-b64url>`
//   payload: compact JSON `{"uid": str, "wid": str, "exp": unix_seconds}`
//   sig:     HMAC-SHA256(payload-b64url) using MCP_CONNECT_SECRET
//
// Returns the verified claims or null. Never throws — callers should treat a
// null result as "not authenticated via MCP" and fall back to their existing
// auth path.

import crypto from 'crypto';

export interface McpConnectClaims {
  uid: string;
  wid: string;
  exp: number;
}

function b64urlToBuffer(s: string): Buffer {
  // Restore standard base64 padding before decoding.
  const pad = (4 - (s.length % 4)) % 4;
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

export function verifyMcpConnectToken(token: string | null | undefined): McpConnectClaims | null {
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
    return null;
  }
  // Constant-time comparison; lengths must match for timingSafeEqual.
  if (expected.length !== provided.length) return null;
  if (!crypto.timingSafeEqual(expected, provided)) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(b64urlToBuffer(payloadB64).toString('utf-8'));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  const c = claims as Record<string, unknown>;
  if (typeof c.uid !== 'string' || typeof c.wid !== 'string' || typeof c.exp !== 'number') {
    return null;
  }
  if (c.exp < Math.floor(Date.now() / 1000)) return null;

  return { uid: c.uid, wid: c.wid, exp: c.exp };
}
