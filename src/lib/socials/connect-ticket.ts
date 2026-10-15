import crypto from 'crypto';

/**
 * A short-lived signed ticket that starts a web social-connect.
 *
 * The connect routes are full-page navigations (the browser has to end up on
 * the provider's consent screen), so they cannot carry an Authorization
 * header. They used to take the user's Firebase ID token in the query string
 * instead, and request URLs are logged, so a connect would leave a token in
 * the logs that signs in as that user, anywhere, for up to an hour.
 *
 * Now the browser trades its ID token for one of these over a POST with the
 * token in a header (`/api/socials/connect-ticket`), and only the ticket goes
 * in the URL. It can do exactly one thing: start a connect for one user into
 * one workspace, for two minutes. That is the same reach as the MCP connect
 * token the connect routes already accept from a URL.
 *
 * HMAC-SHA256 over `connect-ticket:<b64url(json)>` with `MCP_CONNECT_SECRET`.
 * The prefix is domain separation from the OAuth state and the MCP token,
 * which share the secret, so none of the three can be replayed as another.
 */

const TICKET_TTL_SECONDS = 120;
const DOMAIN = 'connect-ticket:';

export interface ConnectTicketClaims {
  uid: string;
  wid: string;
  exp: number;
}

function b64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlToBuffer(s: string): Buffer {
  const pad = (4 - (s.length % 4)) % 4;
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

function sign(payloadB64: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(DOMAIN + payloadB64).digest();
}

/** Null when no secret is configured, so the caller fails closed. */
export function mintConnectTicket(uid: string, wid: string, now = Date.now()): string | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  const claims: ConnectTicketClaims = { uid, wid, exp: Math.floor(now / 1000) + TICKET_TTL_SECONDS };
  const payloadB64 = b64url(Buffer.from(JSON.stringify(claims), 'utf-8'));
  return `${payloadB64}.${b64url(sign(payloadB64, secret))}`;
}

/** The claims of a fresh ticket we signed, or null for anything else. Never throws. */
export function verifyConnectTicket(
  raw: string | null | undefined,
  now = Date.now()
): ConnectTicketClaims | null {
  if (!raw) return null;
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;

  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1) return null;
  const payloadB64 = raw.slice(0, dot);

  const expected = sign(payloadB64, secret);
  let provided: Buffer;
  try {
    provided = b64urlToBuffer(raw.slice(dot + 1));
  } catch {
    // error-reporting: log-only — a malformed signature is the check working.
    return null;
  }
  if (expected.length !== provided.length || !crypto.timingSafeEqual(expected, provided)) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(b64urlToBuffer(payloadB64).toString('utf-8'));
  } catch {
    // error-reporting: log-only — an unparseable payload is a refused ticket.
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  const c = claims as Record<string, unknown>;
  if (typeof c.uid !== 'string' || typeof c.wid !== 'string' || typeof c.exp !== 'number') return null;
  if (c.exp < Math.floor(now / 1000)) return null;
  return { uid: c.uid, wid: c.wid, exp: c.exp };
}
