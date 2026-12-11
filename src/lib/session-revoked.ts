/**
 * A session that was ended on purpose: "Sign out everywhere" (Settings ›
 * Security), or an account disabled or deleted. Shared by the server, which
 * answers such a request, and the browser, which acts on the answer.
 *
 * The sensitive routes verify the ID token with `checkRevoked`
 * (`verifyAuthOrRespond(request, { checkRevoked: true })`) and answer a revoked
 * one 401 with `X-Antwork-Session: revoked`. The browser watches `fetch` once
 * for that header and signs out, so the auth guard sends the person to sign in
 * instead of the page showing a failed request. A header, not the body, so the
 * response the caller gets is never read here.
 */

export const SESSION_HEADER = 'X-Antwork-Session'
export const SESSION_REVOKED = 'session_revoked'

/** Firebase Admin's codes for an ID token whose session or account is gone. */
const REVOKED_CODES = new Set(['auth/id-token-revoked', 'auth/user-disabled', 'auth/user-not-found'])

export function isRevokedSessionError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' && REVOKED_CODES.has(code)
}

function isOwnApi(input: RequestInfo | URL): boolean {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const url = new URL(raw, window.location.origin)
    return url.origin === window.location.origin && url.pathname.startsWith('/api/')
  } catch {
    // error-reporting: log-only — an unparseable URL is not a request to our API.
    return false
  }
}

let installed = false

/**
 * Wrap `window.fetch` once: a same-origin `/api/` answer that says the session
 * was revoked calls `onRevoked`. The response is returned untouched.
 */
export function installRevokedSessionSignOut(onRevoked: () => void): void {
  if (installed || typeof window === 'undefined' || typeof window.fetch !== 'function') return
  installed = true
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await original(input, init)
    if (response.status === 401 && response.headers.get(SESSION_HEADER) === SESSION_REVOKED && isOwnApi(input)) {
      onRevoked()
    }
    return response
  }
}

/** For tests: forget the wrapper. */
export function resetRevokedSessionSignOut(): void {
  installed = false
}
