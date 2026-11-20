'use client'

import { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import type { PublicRoutine } from '@/lib/routines/routines'

export interface RoutineWarningRow {
  id: string
  name: string
}

/**
 * The workspace's routines that will not run unless the user acts (#3005: a
 * ChatGPT routine ChatGPT stopped listening for), for Home's "Needs you".
 *
 * One read of the routines list when Home opens, the same answer the Routines
 * page loads: the workspace's routines, a handful of documents. Empty while
 * loading and when the read fails, so Home never waits on it or shows an error
 * for it.
 */
export function useRoutineWarnings(workspaceId: string | null | undefined): RoutineWarningRow[] {
  const { user } = useAuth()
  const [rows, setRows] = useState<RoutineWarningRow[]>([])

  useEffect(() => {
    if (!user || !workspaceId) return
    let cancelled = false
    void (async () => {
      try {
        const res = await fetch(`/api/workspace/${workspaceId}/routines`, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } })
        if (!res.ok) return
        const data = (await res.json()) as { routines?: PublicRoutine[] }
        if (!cancelled) setRows((data.routines ?? []).filter((r) => r.warning).map((r) => ({ id: r.id, name: r.name })))
      } catch {
        // error-reporting: log-only — Home then shows no routine item; the Routines page reports its own load.
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user, workspaceId])

  return rows
}
