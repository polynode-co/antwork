'use client'

import { useEffect, useRef } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { toast } from 'sonner'
import { DatabaseService } from '@/services/database-service'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Single-workspace MVP: skip the workspace-creation form. When a signed-in user
 * lands here without a workspace, auto-provision one with sensible defaults and
 * drop them on their workspace dashboard.
 */
export default function NewWorkspacePage() {
  const { user, loading: authLoading } = useAuth()
  const { workspaces, loading: workspaceLoading } = useWorkspace()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const creatingRef = useRef(false)
  const navigatedRef = useRef(false)

  useEffect(() => {
    if (navigatedRef.current) return
    if (authLoading || workspaceLoading || subscriptionLoading) return
    if (!user?.uid) return

    // Already has a workspace — bounce them into it.
    if (workspaces.length > 0) {
      navigatedRef.current = true
      const ws = workspaces[0]
      window.location.href = `/workspace/${ws.id}/dashboard`
      return
    }

    if (creatingRef.current) return
    creatingRef.current = true

    const needsFreeTrial = !subscription || subscription.plan === 'free'

    const provisionWorkspace = async () => {
      try {
        const workspaceId = await DatabaseService.createWorkspace(user.uid, {
          name: 'My brand',
        })

        if (needsFreeTrial) {
          try {
            const token = await user.getIdToken()
            await fetch('/api/user/activate-free-plan', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            })
          } catch (e) {
            // Reported: silent, and it decides whether a brand-new account has
            // a trial at all.
            reportHandledError(e, 'workspace_new.activate_free_trial')
          }
        }

        navigatedRef.current = true
        window.location.href = `/workspace/${workspaceId}/dashboard`
      } catch (error) {
        // Reported: this is first-run onboarding. The user is stuck at the door
        // and the toast below cannot say why.
        reportHandledError(error, 'workspace_new.create')
        toast.error('Could not set up your workspace. Please try again.')
        creatingRef.current = false
      }
    }

    provisionWorkspace()
  }, [authLoading, workspaceLoading, subscriptionLoading, user, workspaces, subscription])

  return <BrandedLoading message="Setting up your workspace" />
}
