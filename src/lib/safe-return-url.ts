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

/**
 * Split a return path into a locale-free href and the locale its prefix named.
 *
 * `/login` and `/auth/finish` navigate with next-intl's router, which prefixes
 * the *current* locale itself: `/es/home` pushed from `/es/login` became
 * `/es/es/home`, and a locale-free `/home` pushed from `/auth/finish` (always
 * English, the magic link's continue URL has no prefix) dropped a Spanish
 * reader into English. Pushing `{ href, locale }` is right from either page.
 * A path without a known prefix comes back unchanged with no locale, so the
 * page's own locale applies, which is what a locale-free email link means.
 */
export function splitLocalePrefix(
  path: string,
  locales: readonly string[]
): { href: string; locale?: string } {
  const match = /^\/([^/?#]+)(?=[/?#]|$)(.*)$/.exec(path);
  if (!match || !locales.includes(match[1])) return { href: path };
  const rest = match[2];
  return { href: rest.startsWith('/') ? rest : `/${rest}`, locale: match[1] };
}
