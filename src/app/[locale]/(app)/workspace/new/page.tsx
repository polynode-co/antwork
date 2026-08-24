'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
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
  const t = useTranslations('onboarding.workspaceSetup')
  const { user, userProfile, loading: authLoading } = useAuth()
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
        // Server-side so the plan's workspace limit is actually enforced;
        // Firestore rules cannot count documents, so a client write could never
        // be checked.
        const createToken = await user.getIdToken()
        const createRes = await fetch('/api/workspaces', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${createToken}`,
          },
          body: JSON.stringify({ name: 'My brand' }),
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
        // Straight into the setup sequence, not the dashboard. This is the only
        // path a brand-new account actually takes: /home sends anyone with no
        // workspace here, and this page hard-navigates away, so /home never gets
        // a second look at them and its own onboarding check never runs. Guarded
        // on the stamp anyway, for the rarer case of someone who finished the
        // sequence, deleted every workspace, and provisioned a fresh one.
        window.location.href = userProfile?.onboardingCompletedAt
          ? `/workspace/${workspaceId}/dashboard`
          : '/onboarding'
      } catch (error) {
        // Reported: this is first-run onboarding. The user is stuck at the door
        // and the toast below cannot say why.
        reportHandledError(error, 'workspace_new.create')
        toast.error(errorMessage)
        creatingRef.current = false
      }
    }

    provisionWorkspace()
  }, [authLoading, workspaceLoading, subscriptionLoading, user, userProfile, workspaces, subscription, errorMessage])

  return <BrandedLoading message={t('loading')} />
}
