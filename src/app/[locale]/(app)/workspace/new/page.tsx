'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Provisions a workspace and drops the user into it.
 *
 * Reached two ways: `/home` sends a brand-new account here to get its first
 * workspace, and the sidebar switcher's "Create workspace" sends everyone else.
 *
 * There is no refusal state, because no plan caps how many workspaces an
 * account may hold. There used to be one, and it was reachable by exactly the
 * people it should never have applied to: the browser's workspace list lags the
 * server, so a brand-new account whose workspace already existed server-side
 * was told "You've used your workspaces" as the very first screen of the
 * product, having used none.
 *
 * The empty list distinguishes the two entry paths, which is why the flag below
 * can be derived rather than plumbed: `/home` only sends an account here when it
 * has no workspace at all, and the sidebar button only renders once one has
 * loaded. So an empty list means "provision my first" — which the API treats as
 * idempotent, returning the existing workspace if the list was merely stale —
 * and a non-empty one means "create another", which always creates.
 */
export default function NewWorkspacePage() {
  const t = useTranslations('onboarding.workspaceSetup')
  const { user, loading: authLoading } = useAuth()
  const { workspaces, loading: workspaceLoading } = useWorkspace()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const creatingRef = useRef(false)
  const navigatedRef = useRef(false)
  // Resolved during render, not inside the effect: a string compares by value,
  // so it can join the dependency array without re-arming provisioning.
  const errorMessage = t('error')

  useEffect(() => {
    if (navigatedRef.current) return
    if (authLoading || workspaceLoading || subscriptionLoading) return
    if (!user?.uid) return
    if (creatingRef.current) return

    creatingRef.current = true
    const isFirstWorkspace = workspaces.length === 0
    const needsFreeTrial = !subscription || subscription.plan === 'free'

    const provisionWorkspace = async () => {
      try {
        // Server-side rather than a client Firestore write, so that both entry
        // paths land on one implementation and the first-workspace case can be
        // made idempotent against the MCP side creating it first.
        const createToken = await user.getIdToken()
        const createRes = await fetch('/api/workspaces', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${createToken}`,
          },
          body: JSON.stringify({
            name: isFirstWorkspace ? 'My brand' : `Workspace ${workspaces.length + 1}`,
            provision: isFirstWorkspace,
          }),
        })

        if (!createRes.ok) {
          // error-reporting: log-only — the throw below carries the failure;
          // this only decides whether we can name a reason in it.
          const failure = await createRes.json().catch(() => ({}))
          throw new Error(failure.error || 'Failed to create workspace')
        }
        const { workspaceId } = await createRes.json()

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
        // Connections, not the dashboard. A workspace this new has no accounts
        // and no posts, so every number on the dashboard would be a dash —
        // which is exactly what new sign-ups landed on. Connections is
        // the only page with something on it for them to do.
        window.location.href = `/workspace/${workspaceId}/connections`
      } catch (error) {
        // Reported: this is first-run onboarding. The user is stuck at the door
        // and the toast below cannot say why.
        reportHandledError(error, 'workspace_new.create')
        toast.error(errorMessage)
        creatingRef.current = false
      }
    }

    provisionWorkspace()
  }, [
    authLoading,
    workspaceLoading,
    subscriptionLoading,
    user,
    workspaces,
    subscription,
    errorMessage,
  ])

  return <BrandedLoading message={t('loading')} />
}
