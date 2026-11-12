import type { User } from 'firebase/auth'

/**
 * A ticket for a social-connect URL, fetched with the ID token in a header so
 * the token itself never appears in a URL. See `connect-ticket.ts`.
 */
export async function fetchConnectTicket(user: User, workspaceId: string): Promise<string> {
  const idToken = await user.getIdToken()
  const res = await fetch('/api/socials/connect-ticket', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
    body: JSON.stringify({ workspaceId }),
  })
  if (!res.ok) throw new Error(`connect-ticket ${res.status}`)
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
  opts: { loginVia?: 'unified' } = {},
): URL {
  const url = new URL(redirectUrl)
  url.searchParams.delete('token')
  url.searchParams.set('ticket', ticket)
  if (opts.loginVia) url.searchParams.set('loginVia', opts.loginVia)
  return url
}
