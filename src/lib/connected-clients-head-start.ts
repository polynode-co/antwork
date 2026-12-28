import type { User } from 'firebase/auth'
import type { ConnectedClient } from '@/components/onboarding/install-panel'

/**
 * The connected AI clients, read as soon as the user is known, so Connections
 * says which AI was used last from its first frame instead of moving the page
 * when its own poll answers (#358). Same idea as `prefetchTrialStatus`; the
 * poll (`useConnectedClientsPolling`) starts as before and takes over.
 */
const HEAD_START_MS = 10_000
let headStart: { uid: string; at: number; clients: ConnectedClient[] | null } | null = null

export function prefetchConnectedClients(user: User): void {
  const entry: NonNullable<typeof headStart> = { uid: user.uid, at: Date.now(), clients: null }
  headStart = entry
  void (async () => {
    try {
      const res = await fetch('/api/user/mcp-clients', {
        headers: { Authorization: `Bearer ${await user.getIdToken()}` },
      })
      if (res.ok) entry.clients = ((await res.json()) as { clients?: ConnectedClient[] }).clients ?? []
    } catch {
      // error-reporting: log-only — a head start only; the poll reads the same list.
    }
  })()
}

/** The early read's answer, if it has arrived and is still fresh. */
export function headStartConnectedClients(uid: string): ConnectedClient[] | null {
  if (!headStart || headStart.uid !== uid || Date.now() - headStart.at >= HEAD_START_MS) return null
  return headStart.clients
}
