import type { User } from 'firebase/auth'
import { apiResponseError } from '@/lib/client-failure'
import { CHAT_ORIGIN_PARAM } from '@/lib/socials/connect-origin'

const GATEWAY_STATUSES = new Set([502, 503, 504])

/**
 * A ticket for a social-connect URL, fetched with the ID token in a header so
 * the token itself never appears in a URL. See `connect-ticket.ts`.
 */
export async function fetchConnectTicket(
  user: User,
  workspaceId: string,
  retryDelayMs = 1000,
): Promise<string> {
  const request = async () => {
    const idToken = await user.getIdToken()
    return fetch('/api/socials/connect-ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
      body: JSON.stringify({ workspaceId }),
    })
  }
  let res = await request()
  // A gateway status is the front of the service, never the route (its own
  // failure is a 500 it has reported): one connect met a lone 502 with nothing
  // failing behind it (prd, 2026-11-19). The ticket is a signature and writes
  // nothing, so asking again is safe.
  if (GATEWAY_STATUSES.has(res.status)) {
    await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
    res = await request()
  }
  // The server's verdict, counted by status (`api_<status>`): a bare Error
  // here read as a defect of ours and filed an `$exception` for that 502.
  if (!res.ok) throw await apiResponseError(res, `connect-ticket ${res.status}`)
  const { ticket } = (await res.json()) as { ticket?: string }
  if (!ticket) throw new Error('connect-ticket returned no ticket')
  return ticket
}

/**
 * The OAuth start for a reconnect: the `redirectUrl` that
 * `/api/socials/<docId>/reauthenticate` answered, plus the ticket the connect
 * route authenticates with.
 *
 * Both reconnect buttons used to append the Firebase ID token as `token`,
 * which the connect routes stopped reading in #1802. Every web reconnect then
 * came back 401, went through sign-in to `?connect=<platform>`, and restarted
 * as a plain connect, with `reauthenticate` and `accountId` gone. A picker
 * platform then showed the expired account as "Already connected", locked,
 * with nothing to select (#2829).
 */
export function reauthConnectUrl(
  redirectUrl: string,
  ticket: string,
  /**
   * `switchAccount`: the provider's login screen, for a reconnect that came
   * back signed in as another account (#3520; `switch-account.ts`).
   */
  /**
   * `chatOrigin`: a reconnect an AI's chat started, restarted after its link
   * expired (`RECONNECT_PARAM`), so it still ends on the "go back to your AI"
   * screen (`CHAT_ORIGIN_PARAM`).
   */
  opts: { loginVia?: 'unified'; switchAccount?: boolean; chatOrigin?: boolean } = {},
): URL {
  const url = new URL(redirectUrl)
  url.searchParams.delete('token')
  url.searchParams.set('ticket', ticket)
  if (opts.loginVia) url.searchParams.set('loginVia', opts.loginVia)
  if (opts.switchAccount) url.searchParams.set('switchAccount', 'true')
  if (opts.chatOrigin) url.searchParams.set(CHAT_ORIGIN_PARAM, 'mcp')
  return url
}
