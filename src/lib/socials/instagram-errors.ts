/**
 * Meta's answer when the Instagram account is Personal, not Business or Creator:
 * `IGApiException` code 10, "Access is denied because the instagram account
 * type is not business or creator". Instagram's API never serves a Personal
 * account, so the callback answers it with a toast that says how to switch
 * rather than as a server error (prd, 2026-10-28).
 */
export function isInstagramPersonalAccountError(body: string): boolean {
  try {
    const error = (JSON.parse(body) as { error?: { message?: unknown } }).error;
    return typeof error?.message === 'string' && /account type is not business or creator/i.test(error.message);
  } catch {
    // error-reporting: log-only — a non-JSON body is some other failure, which
    // the callback handles as before.
    return false;
  }
}
