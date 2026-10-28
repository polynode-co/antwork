'use client'

import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { can, type WorkspaceRole } from '@/lib/workspace-roles'

/**
 * The viewer's standing in the current workspace, from the members route:
 * their role, whether roles apply (Agency), and whether approvals do.
 *
 * Shown and hidden off this, never enforced: every route checks the same
 * `can` on its own. One request per workspace per page load, shared by every
 * component that asks; `refresh` reads it again after a change.
 */
export interface WorkspaceAccessView {
  role: WorkspaceRole | null
  rolesOn: boolean
  approvalsOn: boolean
  requireApproval: boolean
  /** May approve or ask for changes on a held post (owner or admin, on a plan with approvals). */
  canDecide: boolean
  /** May change the workspace's settings, approvals included. */
  canEditSettings: boolean
}

type Body = {
  viewerRole?: WorkspaceRole
  rolesOn?: boolean
  approvalsOn?: boolean
  requireApproval?: boolean
}

const cache = new Map<string, Promise<Body>>()

export function accessFrom(body: Body | null): WorkspaceAccessView | null {
  if (!body) return null
  const role = body.viewerRole ?? null
  const rolesOn = body.rolesOn === true
  const approvalsOn = body.approvalsOn === true
  return {
    role,
    rolesOn,
    approvalsOn,
    requireApproval: body.requireApproval === true,
    canDecide: approvalsOn && can(role, 'approve_post', rolesOn),
    canEditSettings: can(role, 'edit_settings', rolesOn),
  }
}

/** `enabled: false` skips the request, for a surface that only needs it in one state. */
export function useWorkspaceAccess(enabled = true): { access: WorkspaceAccessView | null; refresh: () => void } {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id
  const [loaded, setLoaded] = useState<{ workspaceId: string; body: Body } | null>(null)
  const [nonce, setNonce] = useState(0)

  useEffect(() => {
    if (!enabled || !user || !workspaceId) return
    let request = cache.get(workspaceId)
    if (!request) {
      request = (async () => {
        const res = await fetch(`/api/workspace/${workspaceId}/members`, {
          headers: { Authorization: `Bearer ${await user.getIdToken()}` },
        })
        if (!res.ok) throw new Error(`members ${res.status}`)
        return (await res.json()) as Body
      })()
      cache.set(workspaceId, request)
      request.catch(() => {
        // error-reporting: log-only — dropping the cached failure is all this does
        cache.delete(workspaceId)
      })
    }
    let cancelled = false
    request
      .then((body) => !cancelled && setLoaded({ workspaceId, body }))
      .catch(() => {
        // error-reporting: log-only — without it no review action or switch is offered; the routes decide anyway
      })
    return () => {
      cancelled = true
    }
  }, [enabled, user, workspaceId, nonce])

  const refresh = useCallback(() => {
    if (workspaceId) cache.delete(workspaceId)
    setNonce((n) => n + 1)
  }, [workspaceId])

  return { access: loaded && loaded.workspaceId === workspaceId ? accessFrom(loaded.body) : null, refresh }
}
