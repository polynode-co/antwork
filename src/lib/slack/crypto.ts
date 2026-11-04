import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Sealing for Slack secrets (the bot token, a pasted webhook URL) and the
 * install's `state`. AES-256-GCM like webhook signing secrets
 * (`webhooks/secret.ts`), keyed from `MCP_CONNECT_SECRET` with its own label
 * so it is domain-separated from every other use of it.
 */

function cipherKey(label: string): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  return createHash('sha256').update(`${label}:${secret}`).digest();
}

function seal(label: string, plain: string): string | null {
  const key = cipherKey(label);
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

function open(label: string, sealed: unknown): string | null {
  const key = cipherKey(label);
  if (!key || typeof sealed !== 'string' || !sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    // error-reporting: log-only — a value that will not open (tampered, or the
    // key changed) is answered by each caller as "not connected" / "invalid link".
    return null;
  }
}

export const sealSlackSecret = (secret: string) => seal('slack-secret', secret);
export const openSlackSecret = (sealed: unknown) => open('slack-secret', sealed);

export interface InstallState {
  workspaceId: string;
  userId: string;
  /** Epoch ms. */
  exp: number;
}

const STATE_TTL_MS = 15 * 60_000;

/** The install's `state`: who started it, for which workspace, valid 15 minutes. */
export function sealInstallState(input: { workspaceId: string; userId: string }, now = Date.now()): string | null {
  return seal('slack-state', JSON.stringify({ w: input.workspaceId, u: input.userId, exp: now + STATE_TTL_MS }));
}

export function openInstallState(sealed: unknown, now = Date.now()): InstallState | 'invalid' | 'expired' {
  const plain = open('slack-state', sealed);
  if (!plain) return 'invalid';
  try {
    const parsed = JSON.parse(plain) as { w?: unknown; u?: unknown; exp?: unknown };
    if (typeof parsed.w !== 'string' || typeof parsed.u !== 'string' || typeof parsed.exp !== 'number') return 'invalid';
    if (parsed.exp < now) return 'expired';
    return { workspaceId: parsed.w, userId: parsed.u, exp: parsed.exp };
  } catch {
    // error-reporting: log-only — a state we did not seal; the callback says the link is invalid.
    return 'invalid';
  }
}

/** Slack ignores requests signed more than 5 minutes ago (replay protection). */
const SIGNATURE_MAX_AGE_S = 5 * 60;

/**
 * Slack's `x-slack-signature`: `v0=` + HMAC-SHA256 of `v0:<timestamp>:<raw body>`,
 * and a timestamp within five minutes.
 * https://api.slack.com/authentication/verifying-requests-from-slack
 */
export function verifySlackSignature(
  signingSecret: string,
  input: { timestamp?: string | null; signature?: string | null; body: string },
  nowMs = Date.now(),
): boolean {
  const ts = Number(input.timestamp);
  if (!signingSecret || !input.signature || !Number.isFinite(ts)) return false;
  if (Math.abs(nowMs / 1000 - ts) > SIGNATURE_MAX_AGE_S) return false;
  const expected = Buffer.from(
    'v0=' + createHmac('sha256', signingSecret).update(`v0:${input.timestamp}:${input.body}`).digest('hex'),
  );
  const given = Buffer.from(input.signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
