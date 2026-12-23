import crypto from 'crypto';

/** The Meta apps a person can remove Antwork from. Each has its own secret and its own user ids. */
export type MetaApp = 'facebook' | 'instagram' | 'threads';

export interface MetaAppSecret {
  secret: string;
  /** More than one when apps share a secret, as in a setup with a single Meta app. */
  apps: MetaApp[];
}

/** A verified notice from Meta: whom it names, which app sent it, and when. */
export interface MetaNotice {
  userId: string;
  apps: MetaApp[];
  /** `issued_at`, in seconds; null when the payload carries none. */
  issuedAt: number | null;
}

/**
 * The user id in a payload. Meta documents a string; a number past the safe
 * integer range was already rounded by `JSON.parse`, so it names someone else.
 */
function readUserId(value: unknown): string {
  if (typeof value === 'string') return value;
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : '';
}

/**
 * Meta's `signed_request`: `<signature>.<payload>`, both base64url. The
 * signature is HMAC-SHA256 of the encoded payload under the app secret.
 *
 * Facebook Login, Instagram Login and Threads can each sign with their own
 * secret, so the request is checked against every one configured. Answers only
 * when one of them verifies, with the apps that secret belongs to: a user id
 * means nothing outside the app that sent it.
 */
export function readSignedRequest(signedRequest: string, secrets: readonly MetaAppSecret[]): MetaNotice | null {
  const parts = signedRequest.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encodedSignature, payload] = parts;

  const signature = Buffer.from(encodedSignature, 'base64url');
  const signer = secrets.find(({ secret }) => {
    const expected = crypto.createHmac('sha256', secret).update(payload).digest();
    return signature.length === expected.length && crypto.timingSafeEqual(signature, expected);
  });
  if (!signer) return null;

  let data: { algorithm?: unknown; user_id?: unknown; issued_at?: unknown } | null;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    // error-reporting: log-only — a payload that is not JSON names no user; the caller answers 400.
    return null;
  }
  if (!data) return null;
  if (typeof data.algorithm === 'string' && data.algorithm.toUpperCase() !== 'HMAC-SHA256') return null;
  const userId = readUserId(data.user_id);
  if (!userId) return null;
  const issuedAt = typeof data.issued_at === 'number' && data.issued_at > 0 ? data.issued_at : null;
  return { userId, apps: signer.apps, issuedAt };
}

/**
 * The app secrets a Meta callback may be signed with, from the connect flows'
 * own configuration. Instagram and Threads fall back to the Facebook app's
 * secret when they have none, as their token calls do.
 */
export function metaAppSecrets(env: NodeJS.ProcessEnv = process.env): MetaAppSecret[] {
  const configured: Array<[MetaApp, string | undefined]> = [
    ['facebook', env.FACEBOOK_CLIENT_SECRET],
    ['instagram', env.INSTAGRAM_CLIENT_SECRET || env.FACEBOOK_CLIENT_SECRET],
    ['threads', env.THREADS_CLIENT_SECRET || env.FACEBOOK_CLIENT_SECRET],
  ];
  const bySecret = new Map<string, MetaApp[]>();
  for (const [app, secret] of configured) {
    if (secret) bySecret.set(secret, [...(bySecret.get(secret) ?? []), app]);
  }
  return [...bySecret].map(([secret, apps]) => ({ secret, apps }));
}
