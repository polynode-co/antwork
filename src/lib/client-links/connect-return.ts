/**
 * Bringing a client back to their link after a social connect.
 *
 * Every OAuth callback ends on the app's Connections page
 * (`/workspace/<id>/connections?success=…`, `?error=…`, or `?select=<p>&sessionId=…`
 * for a picker), which needs a login the client does not have. Rather than
 * teach thirteen callbacks and their shared helpers a second destination, the
 * connect started from a link (`/api/client/[token]/connect/[platform]`)
 * leaves this cookie, and the proxy turns that one landing into the client's
 * own pages: `/client/<token>/select` for a picker, `/client/<token>/connected`
 * for the outcome. Only a landing that carries a callback's params and names
 * the cookie's workspace is redirected, so an owner who tested their own link
 * and then opens Connections is not sent anywhere.
 *
 * HttpOnly: it holds the link token, which the browser already has in the
 * page URL; nothing on the page needs to read it. Pure, so the proxy can use it.
 */
import { LOST_PAGES_PARAM, parseLostPages } from '@/lib/socials/facebook-callback-pages'

export const CLIENT_CONNECT_COOKIE = 'antwork_client_connect'
/** Long enough for a provider login plus a picker, like the connect-origin cookie. */
export const CLIENT_CONNECT_MAX_AGE_SECONDS = 30 * 60

const WORKSPACE_ID = /^[A-Za-z0-9]{1,40}$/
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/
const SESSION_ID = /^[A-Za-z0-9_-]{1,100}$/
const CODE = /^[a-z0-9_]{1,80}$/
const PICKERS = new Set(['linkedin', 'facebook', 'youtube', 'google_business'])
const LANDING = /^\/(?:(?:en|es)\/)?(?:workspace\/([A-Za-z0-9]{1,40})\/(?:connections|analytics)|home)\/?$/

export interface ClientConnectCookie {
  workspaceId: string
  locale: 'en' | 'es'
  token: string
}

export function clientConnectCookieValue(cookie: ClientConnectCookie): string {
  return `${cookie.workspaceId}.${cookie.locale}.${cookie.token}`
}

export function parseClientConnectCookie(raw: string | undefined | null): ClientConnectCookie | null {
  if (!raw) return null
  const [workspaceId, locale, token, ...rest] = raw.split('.')
  if (rest.length || !WORKSPACE_ID.test(workspaceId ?? '') || !TOKEN.test(token ?? '')) return null
  if (locale !== 'en' && locale !== 'es') return null
  return { workspaceId, locale, token }
}

/**
 * Where a callback's landing should go instead, for a client mid-connect, or
 * null to leave the request alone. Path and query, on our own host.
 */
export function clientConnectReturnPath(
  pathname: string,
  searchParams: URLSearchParams,
  rawCookie: string | undefined | null
): string | null {
  const cookie = parseClientConnectCookie(rawCookie)
  if (!cookie) return null
  const landing = LANDING.exec(pathname)
  if (!landing) return null
  if (landing[1] && landing[1] !== cookie.workspaceId) return null

  const base = `${cookie.locale === 'es' ? '/es' : ''}/client/${cookie.token}`
  const select = searchParams.get('select')
  const sessionId = searchParams.get('sessionId')
  if (select && sessionId) {
    if (!PICKERS.has(select) || !SESSION_ID.test(sessionId)) return null
    return `${base}/select?${new URLSearchParams({ platform: select, sessionId })}`
  }

  const out = new URLSearchParams()
  for (const key of ['success', 'error', 'platform'] as const) {
    const value = searchParams.get(key)
    if (value && CODE.test(value)) out.set(key, value)
  }
  // Facebook Pages this connect cut off, named on the client's page.
  const lost = parseLostPages(searchParams.get(LOST_PAGES_PARAM))
  if (lost.length > 0) out.set(LOST_PAGES_PARAM, lost.join(','))
  if (!out.has('success') && !out.has('error') && lost.length === 0) return null
  return `${base}/connected?${out}`
}
