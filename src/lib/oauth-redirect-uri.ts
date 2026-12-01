/**
 * The consent page's own check of the `redirect_uri` the OAuth callback hands
 * back, made before the browser is sent there. It mirrors
 * `agent-service/app/oauth/redirect_uri.py`, which refuses the same URIs at
 * registration, /authorize and the callback; this is the second lock.
 *
 * Allowed: https, http on a loopback host, a desktop app's own scheme
 * (`NATIVE_APP_SCHEMES`), or an RFC 8252 reverse-domain scheme
 * (`com.example.app:/callback`).
 */

/** Must equal `NATIVE_APP_SCHEMES` in `agent-service/app/oauth/redirect_uri.py`. */
export const NATIVE_APP_SCHEMES: readonly string[] = [
  'antigravity',
  'claude',
  'cursor',
  'kiro',
  'raycast',
  'trae',
  'vscode',
  'vscode-insiders',
  'windsurf',
  'zed',
]

const REVERSE_DOMAIN_SCHEME = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/

function isLoopbackHost(hostname: string): boolean {
  // URL keeps the brackets on an IPv6 literal and folds 127.1 and friends
  // into dotted form.
  return hostname === 'localhost' || hostname === '[::1]' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)
}

export function isAllowedRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== 'string' || !uri) return false
  // The browser drops tabs and newlines inside a URL and trims control
  // characters around it; no real callback carries them.
  if (/[\u0000- \u007f\\]/.test(uri)) return false
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    // error-reporting: log-only — an unparsable URI is simply refused.
    return false
  }
  if (url.hash) return false
  const scheme = url.protocol.slice(0, -1).toLowerCase()
  if (scheme === 'https') return url.hostname !== ''
  if (scheme === 'http') return isLoopbackHost(url.hostname)
  if (NATIVE_APP_SCHEMES.includes(scheme)) return true
  return REVERSE_DOMAIN_SCHEME.test(scheme)
}
