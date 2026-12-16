import crypto from 'crypto';
import { PAST_DUE_GRACE_DAYS } from './past-due';

/**
 * The signed link that opens Stripe's card form for one customer without an
 * Antwork sign-in: the failed-payment email's button (`billing_update_url`,
 * `past-due-notices.ts`) and the MCP billing notice (`billingNotice`,
 * `agent-service/app/mcp/billing_notice.py`, which mints the same token).
 * Someone who uses Antwork only through an AI assistant never signs in on the
 * web, so a link to `/billing` was one they could not use.
 *
 * `GET /api/billing/update-card?t=<token>` verifies it and sends the browser to
 * Stripe for the user it names: the open invoice's page while a renewal is
 * unpaid, else a customer portal session on the `payment_method_update` flow.
 * That is all the token can do: it signs no one in, reads nothing back
 * to the browser, and names no workspace. It lasts until a few days after the
 * grace ends, so the email still works on its last day, and a portal session
 * (which expires within minutes) is only created when the link is opened.
 *
 * Token: `<b64url(json {uid, exp})>.<b64url(HMAC-SHA256)>`, the HMAC taken over
 * `billing-card-update:<payload>` with `MCP_CONNECT_SECRET`. The prefix keeps
 * it apart from the connect token, the connect ticket and the OAuth state,
 * which share that secret: none of them verifies as another.
 */

const DOMAIN = 'billing-card-update:';
const DAY_SECONDS = 86_400;

/**
 * Days the link outlives the grace end. Stripe keeps retrying the card after
 * the grace (the accounts are paused, the plan is not cancelled yet) for up
 * to about two weeks from the first failure, so every email's button, the
 * day-0 one included, still pays the invoice until Stripe gives up.
 */
export const CARD_UPDATE_DAYS_AFTER_GRACE = 14;

export interface CardUpdateClaims {
  uid: string;
  exp: number;
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function b64urlToBuffer(s: string): Buffer {
  const pad = (4 - (s.length % 4)) % 4;
  return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad), 'base64');
}

function sign(payloadB64: string, secret: string): Buffer {
  return crypto.createHmac('sha256', secret).update(DOMAIN + payloadB64).digest();
}

/**
 * When a link for a grace ending at `graceEndMs` stops working (epoch
 * seconds): two weeks after it, and at least a day from now. Without a grace
 * end, a full grace from now.
 */
export function cardUpdateExpiry(graceEndMs: number | null, nowMs: number = Date.now()): number {
  const nowS = Math.floor(nowMs / 1000);
  const endS = graceEndMs === null ? nowS + PAST_DUE_GRACE_DAYS * DAY_SECONDS : Math.floor(graceEndMs / 1000);
  return Math.max(endS + CARD_UPDATE_DAYS_AFTER_GRACE * DAY_SECONDS, nowS + DAY_SECONDS);
}

/** Null when no secret is configured, so the caller falls back to a link that needs a sign-in. */
export function mintCardUpdateToken(
  uid: string,
  exp: number,
  secret: string | undefined = process.env.MCP_CONNECT_SECRET
): string | null {
  if (!secret || !uid) return null;
  const payloadB64 = b64url(Buffer.from(JSON.stringify({ uid, exp }), 'utf-8'));
  return `${payloadB64}.${b64url(sign(payloadB64, secret))}`;
}

/** The claims of an unexpired token we signed, or null for anything else. Never throws. */
export function verifyCardUpdateToken(
  raw: string | null | undefined,
  nowMs: number = Date.now(),
  secret: string | undefined = process.env.MCP_CONNECT_SECRET
): CardUpdateClaims | null {
  if (!raw || !secret || raw.length > 1024) return null;
  const dot = raw.indexOf('.');
  if (dot <= 0 || dot === raw.length - 1 || raw.indexOf('.', dot + 1) !== -1) return null;
  const payloadB64 = raw.slice(0, dot);
  const expected = sign(payloadB64, secret);
  const provided = b64urlToBuffer(raw.slice(dot + 1));
  if (provided.length !== expected.length || !crypto.timingSafeEqual(provided, expected)) return null;
  let claims: unknown;
  try {
    claims = JSON.parse(b64urlToBuffer(payloadB64).toString('utf-8'));
  } catch {
    // error-reporting: log-only — a signed payload that is not JSON was not
    // signed by us; rejecting it is the check working.
    return null;
  }
  if (!claims || typeof claims !== 'object') return null;
  const { uid, exp } = claims as Record<string, unknown>;
  if (typeof uid !== 'string' || !uid || typeof exp !== 'number' || !Number.isFinite(exp)) return null;
  if (exp <= Math.floor(nowMs / 1000)) return null;
  return { uid, exp };
}

/** The public link, or null without a secret. */
export function cardUpdateUrl(
  uid: string,
  graceEndMs: number | null,
  nowMs: number = Date.now(),
  options: { secret?: string; baseUrl?: string } = {}
): string | null {
  const token = mintCardUpdateToken(uid, cardUpdateExpiry(graceEndMs, nowMs), options.secret ?? process.env.MCP_CONNECT_SECRET);
  if (!token) return null;
  const base = (options.baseUrl ?? process.env.APP_URL ?? 'https://antwork.io').replace(/\/+$/, '');
  return `${base}/api/billing/update-card?t=${encodeURIComponent(token)}`;
}
