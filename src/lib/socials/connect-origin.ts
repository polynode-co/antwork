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

/** Browser side: did the connect coming back start in an AI's chat? */
export function readMcpConnectOrigin(): boolean {
  if (typeof document === 'undefined') return false
  return document.cookie.split('; ').some((c) => c === `${CONNECT_ORIGIN_COOKIE}=mcp`)
}

export function clearMcpConnectOrigin(): void {
  if (typeof document === 'undefined') return
  document.cookie = `${CONNECT_ORIGIN_COOKIE}=; path=/; max-age=0`
}
