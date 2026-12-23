import crypto from 'crypto';

/**
 * Meta's `signed_request`: `<signature>.<payload>`, both base64url. The
 * signature is HMAC-SHA256 of the encoded payload under the app secret.
 *
 * Facebook Login, Instagram Login and Threads can each sign with their own
 * secret, so the request is checked against every one configured. Returns the
 * app-scoped user id only when one of them verifies.
 */
export function readSignedRequest(signedRequest: string, secrets: readonly string[]): { userId: string } | null {
  const parts = signedRequest.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [encodedSignature, payload] = parts;

  const signature = Buffer.from(encodedSignature, 'base64url');
  const verified = secrets.some((secret) => {
    const expected = crypto.createHmac('sha256', secret).update(payload).digest();
    return signature.length === expected.length && crypto.timingSafeEqual(signature, expected);
  });
  if (!verified) return null;

  let data: { algorithm?: unknown; user_id?: unknown };
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    // error-reporting: log-only — a payload that is not JSON names no user; the caller answers 400.
    return null;
  }
  if (typeof data.algorithm === 'string' && data.algorithm.toUpperCase() !== 'HMAC-SHA256') return null;
  const userId = typeof data.user_id === 'string' || typeof data.user_id === 'number' ? String(data.user_id) : '';
  return userId ? { userId } : null;
}

/** The app secrets a Meta callback may be signed with, from the connect flows' own configuration. */
export function metaAppSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const secrets = [env.FACEBOOK_CLIENT_SECRET, env.INSTAGRAM_CLIENT_SECRET, env.THREADS_CLIENT_SECRET];
  return [...new Set(secrets.filter((s): s is string => Boolean(s)))];
}
