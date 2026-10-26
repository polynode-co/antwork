'use client'

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import type { WorkspaceLimits } from '@/lib/limits/limits-view'

/**
 * The workspace's post quota and per-account daily caps
 * (`/api/workspace/[id]/limits`). Null while loading or on failure: the
 * callers show nothing rather than a guess. `revision` refetches, for a page
 * that knows it just changed the counts (a post scheduled, an account added).
 */
export function useWorkspaceLimits(workspaceId: string | undefined, revision: unknown = 0): WorkspaceLimits | null {
  const { user } = useAuth()
  const [state, setState] = React.useState<{ key: string; value: WorkspaceLimits | null } | null>(null)
  const key = `${workspaceId}`

  React.useEffect(() => {
    if (!user || !workspaceId) return
    let cancelled = false
    void (async () => {
      try {
        const token = await user.getIdToken()
        const response = await fetch(`/api/workspace/${workspaceId}/limits`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        const body = response.ok ? ((await response.json()) as WorkspaceLimits) : null
        if (!cancelled) setState({ key, value: body })
      } catch {
        // error-reporting: log-only — advisory figures; the server still enforces the caps
        if (!cancelled) setState({ key, value: null })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, key, revision])

  return state?.key === key ? state.value : null
}
