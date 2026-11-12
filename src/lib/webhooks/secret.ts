import { randomBytes } from 'node:crypto';
import { openLabelled, sealLabelled } from '@/lib/crypto/sealed';

/**
 * Signing secrets: `whsec_` + base64 of 24 random bytes, the Standard Webhooks
 * form, so a receiver's library takes it as it is.
 *
 * Stored sealed (AES-256-GCM, the client-link pattern in
 * `client-links/client-links.ts`), because unlike an API key it has to be
 * read back to sign with, by `crypto/sealed.ts` under its own label.
 */

export const WEBHOOK_SECRET_PREFIX = 'whsec_';

export function generateWebhookSecret(): string {
  return `${WEBHOOK_SECRET_PREFIX}${randomBytes(24).toString('base64')}`;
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
  return sealLabelled(label, secret);
}

export function openWebhookSecret(sealed: unknown): string | null {
  return openSecret('webhook-secret', sealed);
}

export function openSecret(label: string, sealed: unknown): string | null {
  return openLabelled(label, sealed);
}
