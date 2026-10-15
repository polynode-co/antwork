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
