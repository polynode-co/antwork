import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Signing secrets: `whsec_` + base64 of 24 random bytes, the Standard Webhooks
 * form, so a receiver's library takes it as it is.
 *
 * Stored sealed (AES-256-GCM, the client-link pattern in
 * `client-links/client-links.ts`), because unlike an API key it has to be
 * read back to sign with. The key is derived from `MCP_CONNECT_SECRET` with
 * its own label, so it is domain-separated from every other use of it.
 */

export const WEBHOOK_SECRET_PREFIX = 'whsec_';

export function generateWebhookSecret(): string {
  return `${WEBHOOK_SECRET_PREFIX}${randomBytes(24).toString('base64')}`;
}

function cipherKey(label = 'webhook-secret'): Buffer | null {
  const secret = process.env.MCP_CONNECT_SECRET;
  if (!secret) return null;
  return createHash('sha256').update(`${label}:${secret}`).digest();
}

/** Null when no secret is configured, so creating an endpoint fails closed. */
export function sealWebhookSecret(secret: string): string | null {
  return sealSecret('webhook-secret', secret);
}

/**
 * Seal any secret Antwork must read back later under its own `label`, so each
 * use gets a key of its own: a routine's Claude trigger token
 * (`routine-trigger`), a ChatGPT event subscription's signing secret
 * (`mcp-event-secret`). Null when no key is configured: callers fail closed.
 */
export function sealSecret(label: string, secret: string): string | null {
  const key = cipherKey(label);
  if (!key) return null;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
}

export function openWebhookSecret(sealed: unknown): string | null {
  return openSecret('webhook-secret', sealed);
}

export function openSecret(label: string, sealed: unknown): string | null {
  const key = cipherKey(label);
  if (!key || typeof sealed !== 'string' || !sealed) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    if (raw.length < 29) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    // error-reporting: log-only — a secret that will not open means the
    // endpoint cannot be signed for; the delivery records that and stops.
    return null;
  }
}
