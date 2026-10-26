'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'

/**
 * First names of the current workspace's members, keyed by uid, for saying who
 * wrote a post. Null for a workspace of one: there is nobody to tell apart, so
 * nothing extra is rendered and nothing is fetched.
 *
 * One request per workspace per page load, shared by every row that asks.
 */
const cache = new Map<string, Promise<Record<string, string>>>()

export function useWorkspaceMemberNames(): Record<string, string> | null {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id
  const shared = (currentWorkspace?.members?.length ?? 0) > 1
  const [names, setNames] = useState<Record<string, string> | null>(null)

  useEffect(() => {
    if (!user || !workspaceId || !shared) return
    let request = cache.get(workspaceId)
    if (!request) {
      request = (async () => {
        const res = await fetch(`/api/workspace/${workspaceId}/members`, {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        })
        if (!res.ok) throw new Error(`members ${res.status}`)
        const body = (await res.json()) as { members: Array<{ uid: string; name: string | null; email: string | null }> }
        return Object.fromEntries(
          body.members.map((m) => [m.uid, (m.name || m.email || '').split(/[\s@]/)[0]])
        )
      })()
      cache.set(workspaceId, request)
      // A failed read is retried on the next mount rather than cached.
      request.catch(() => {
        // error-reporting: log-only — dropping the cached failure is all this does
        cache.delete(workspaceId)
      })
    }
    let cancelled = false
    request
      .then((map) => !cancelled && setNames(map))
      .catch(() => {
        // error-reporting: log-only — without names the rows simply do not say who wrote them
      })
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, shared])

  return shared ? names : null
}
