import { createHmac } from 'node:crypto';
import { WEBHOOK_SECRET_PREFIX } from './secret';

/**
 * Standard Webhooks signing (standardwebhooks.com, as Svix, Resend and OpenAI
 * send): HMAC-SHA256 over `${id}.${timestamp}.${body}` with the secret's
 * base64-decoded bytes, sent as `webhook-signature: v1,<base64>`.
 */
export function signWebhook(secret: string, id: string, timestampSeconds: number, body: string): string {
  const key = Buffer.from(secret.startsWith(WEBHOOK_SECRET_PREFIX) ? secret.slice(WEBHOOK_SECRET_PREFIX.length) : secret, 'base64');
  const mac = createHmac('sha256', key).update(`${id}.${timestampSeconds}.${body}`).digest('base64');
  return `v1,${mac}`;
}

export function webhookHeaders(secret: string, id: string, timestampSeconds: number, body: string): Record<string, string> {
  return {
    'webhook-id': id,
    'webhook-timestamp': String(timestampSeconds),
    'webhook-signature': signWebhook(secret, id, timestampSeconds, body),
    'User-Agent': 'Antwork-Webhooks/1.0 (+https://antwork.io/docs/api/webhooks)',
  };
}
