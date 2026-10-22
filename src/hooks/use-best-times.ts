'use client'

import React from 'react'
import { useAuth } from '@/components/auth/auth-context'
import type { BestTimes } from '@/lib/best-times/engine'

/**
 * One account's best times (`/api/workspace/[id]/best-times`), in the
 * viewer's timezone. Null while loading, without an account, or on failure:
 * callers fall back to what they showed before.
 */
export function useBestTimes(workspaceId: string | undefined, accountId: string | undefined): BestTimes | null {
  const { user } = useAuth()
  const [state, setState] = React.useState<{ key: string; value: BestTimes | null } | null>(null)
  const key = `${workspaceId}:${accountId}`

  React.useEffect(() => {
    if (!user || !workspaceId || !accountId) return
    let cancelled = false
    void (async () => {
      try {
        const token = await user.getIdToken()
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
        const params = new URLSearchParams({ accountId, tz })
        const response = await fetch(`/api/workspace/${workspaceId}/best-times?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        const body = response.ok ? ((await response.json()) as { bestTimes?: BestTimes }) : {}
        if (!cancelled) setState({ key, value: body.bestTimes ?? null })
      } catch {
        // error-reporting: log-only — suggestions fall back to the common times
        if (!cancelled) setState({ key, value: null })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId, accountId, key])

  return state?.key === key ? state.value : null
}
