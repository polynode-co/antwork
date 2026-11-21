/**
 * X's answer when the account being connected is suspended by X.
 *
 * `GET /2/users/me` returns 403 with a problem document whose `type` is
 * `https://api.twitter.com/2/problems/user-suspended` ("The user used for
 * authentication is suspended"). Nothing on our side can fix it, so the
 * connect callback names it instead of the generic profile-fetch failure
 * (#3200).
 */
export function isXUserSuspendedError(status: number, body: string): boolean {
  if (status !== 403) return false
  try {
    const parsed = JSON.parse(body) as { type?: unknown }
    return typeof parsed.type === 'string' && parsed.type.endsWith('/user-suspended')
  } catch {
    // error-reporting: log-only — a non-JSON body is just not this error.
    return false
  }
}
