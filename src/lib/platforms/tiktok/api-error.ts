/**
 * TikTok API v2 errors arrive as `{ data, error: { code, message, log_id } }`,
 * on a failing status and also on a 200. `scope_not_authorized` (401) means
 * the user did not grant a scope the endpoint needs; `access_token_invalid`
 * (401) is the one a token refresh fixes.
 * https://developers.tiktok.com/doc/tiktok-api-v2-error-handling
 */
export const TIKTOK_SCOPE_NOT_AUTHORIZED = 'scope_not_authorized';

/** The `error.code` of a TikTok response body, or null. Never throws. */
export function tiktokErrorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && code !== '' && code !== 'ok' ? code : null;
}

/** Parse a body that may not be JSON. */
export function parseTikTokBody(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // error-reporting: log-only — a non-JSON error page; the caller reports
    // the status, which is all such a body can tell us
    return null;
  }
}
