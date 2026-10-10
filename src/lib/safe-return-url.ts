/**
 * Where to send someone after they sign in, from a `returnUrl` query value.
 *
 * `/login` and `/auth/finish` used to follow any absolute `http(s)://` value,
 * so `antwork.io/login?returnUrl=https://anywhere` bounced a freshly signed-in
 * user to another site: an open redirect with our domain on the link. The one
 * legitimate absolute value is the OAuth consent page passing its own
 * `window.location.href`, which is same-origin.
 *
 * So: resolve against our origin, keep it only if it stays on our origin, and
 * return it as a path (path + query + hash). Anything else, including
 * protocol-relative `//host` and `javascript:`, falls back.
 */
export function safeReturnPath(raw: string | null | undefined, origin: string, fallback = '/home'): string {
  if (!raw) return fallback
  let value = raw
  try {
    value = decodeURIComponent(raw)
  } catch {
    // error-reporting: log-only — a malformed escape is a bad link, not a bug.
    return fallback
  }
  try {
    const url = new URL(value, origin)
    if (url.origin !== new URL(origin).origin) return fallback
    return `${url.pathname}${url.search}${url.hash}` || fallback
  } catch {
    // error-reporting: log-only — an unparseable value falls back.
    return fallback
  }
}
