import { timingSafeEqual } from 'crypto';
import { headers } from 'next/headers';

/**
 * A shared secret for a self-hosted copy without Google Cloud.
 *
 * Antwork's own deployment authenticates its machine callers with Google-signed
 * OIDC tokens (`oidc-auth.ts`): Cloud Scheduler on `/api/cron/*`, Cloud Tasks
 * on the publish route. A copy with no Google Cloud has neither, so
 * `CRON_SECRET` stands in for both on the routes that let such a copy publish:
 * `/api/cron/publish-due`, which the self-hoster calls from any scheduler, and
 * the publish route it calls in turn. Unset, nothing here admits anyone.
 *
 * Shorter than `MIN_LENGTH` counts as unset, so a placeholder never opens the
 * routes.
 */
const MIN_LENGTH = 32;

export function cronSecret(): string | null {
  const secret = process.env.CRON_SECRET?.trim();
  return secret && secret.length >= MIN_LENGTH ? secret : null;
}

/** True when `authorization` is `Bearer <CRON_SECRET>`, compared in constant time. */
export function matchesCronSecret(authorization: string | null | undefined): boolean {
  const secret = cronSecret();
  if (!secret || !authorization?.startsWith('Bearer ')) return false;
  const given = Buffer.from(authorization.slice('Bearer '.length).trim());
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The current request carries `CRON_SECRET`. */
export async function verifyCronSecretRequest(): Promise<boolean> {
  return matchesCronSecret((await headers()).get('authorization'));
}
