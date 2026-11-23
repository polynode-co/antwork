import type { NextResponse } from 'next/server'

/**
 * Whether the social connect now coming back started from an AI's chat.
 *
 * A link from `get_connection_urls` goes straight to `/api/socials/<p>/connect`
 * with an `mcpToken`, so none of our pages renders before the provider and
 * nothing client-side can remember where the user came from. Every callback
 * then lands on Connections: the whole app, for someone who has only ever used
 * Antwork through Claude, with nothing telling them to go back to it.
 *
 * So the connect route leaves this cookie on its redirect to the provider, and
 * Connections reads it on the way back and sends the user to the step's
 * "connected, go back to <client>" screen instead. A web connect clears it, so
 * a later click in the app is never mistaken for one. Not HttpOnly on purpose:
 * the only reader is the browser, and it carries nothing but the word "mcp".
 */
export const CONNECT_ORIGIN_COOKIE = 'antwork_connect_origin'

/** Long enough for a provider login plus a picker. */
const MAX_AGE_SECONDS = 30 * 60

export function markConnectOrigin<T extends NextResponse>(response: T, surface: 'mcp' | 'web'): T {
  if (surface === 'mcp') {
    response.cookies.set(CONNECT_ORIGIN_COOKIE, 'mcp', {
      path: '/',
      maxAge: MAX_AGE_SECONDS,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
    })
  } else {
    response.cookies.delete(CONNECT_ORIGIN_COOKIE)
  }
  return response
}

/**
 * The query param a web connect carries when it restarts one an AI's chat
 * started: the chat link expired, `connect-auth.ts` sent the user through
 * sign-in to `?connect=<platform>` with the `mcp` cookie set, and the
 * Connections page starts the connect again with a web ticket. Without it that
 * web connect would clear the cookie and the success would land on
 * Connections instead of the "go back to your AI" screen. It only ever keeps
 * the word "mcp"; it grants nothing.
 */
export const CHAT_ORIGIN_PARAM = 'origin'

/** Which origin a connect route should leave, given who authenticated it. */
export function connectOriginFor(surface: 'mcp' | 'web' | 'client_link', searchParams: URLSearchParams): 'mcp' | 'web' {
  return surface === 'mcp' || searchParams.get(CHAT_ORIGIN_PARAM) === 'mcp' ? 'mcp' : 'web'
}

/** Browser side: did the connect coming back start in an AI's chat? */
export function readMcpConnectOrigin(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split('; ').some((c) => c === `${CONNECT_ORIGIN_COOKIE}=mcp`)
}

export function clearMcpConnectOrigin(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${CONNECT_ORIGIN_COOKIE}=; path=/; max-age=0`
}

/**
 * Which Meta flow the Facebook connect now in flight was sent through, as
 * `facebook:unified` or `facebook:facebook`. The connect route picks the flow
 * server-side, so the browser's own `social_connect_abandoned` (Connections,
 * no outcome came back) could not say which dialog the user walked away from
 * (#3255). Keyed by platform so an abandon on another platform never borrows
 * it. Not HttpOnly for the same reason as the origin cookie, and it carries
 * nothing but those two words.
 */
export const CONNECT_LOGIN_TYPE_COOKIE = 'antwork_connect_login_type'

export function markConnectLoginType<T extends NextResponse>(response: T, platform: 'facebook', loginType: 'unified' | 'facebook'): T {
  response.cookies.set(CONNECT_LOGIN_TYPE_COOKIE, `${platform}:${loginType}`, {
    path: '/',
    maxAge: MAX_AGE_SECONDS,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
  })
  return response
}

/** Browser side: the flow of the connect on `platform`, then forget it. Undefined when none was left. */
export function takeConnectLoginType(platform: string): string | undefined {
  if (typeof document === 'undefined') return undefined
  const prefix = `${CONNECT_LOGIN_TYPE_COOKIE}=`
  const raw = document.cookie.split('; ').find((c) => c.startsWith(prefix))?.slice(prefix.length)
  if (!raw) return undefined
  document.cookie = `${CONNECT_LOGIN_TYPE_COOKIE}=; path=/; max-age=0`
  const [p, loginType] = decodeURIComponent(raw).split(':')
  return p === platform && loginType ? loginType : undefined
}
