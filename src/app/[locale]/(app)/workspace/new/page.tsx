'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Layers } from 'lucide-react'
import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { getPlanLimits, resolveEntitledPlan } from '@/lib/plan-limits'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { RaisedButton } from '@/components/ui/raised-button'
import { AppEmptyState } from '@/components/ui/app-surface'

type LimitInfo = { plan: string; limit: number; used: number }

/**
 * Provisions a workspace and drops the user into it.
 *
 * Reached two ways: `/home` sends a brand-new account here to get its first
 * workspace, and the sidebar switcher's "Create workspace" sends everyone else.
 *
 * The second path used to do nothing visible. The page bounced anyone who
 * already had a workspace straight back into it, so a free user clicking
 * "Create workspace" landed where they started with no explanation — and the
 * server's perfectly good "your free plan includes 1 workspace" refusal was
 * never reached, because the request was never made.
 *
 * Now the limit is what the user sees. It is checked twice on purpose: from the
 * cached subscription so the answer renders immediately rather than after a
 * round-trip, and from the server's 429, which is the authority — the client
 * copy can be stale, and `canCreateWorkspace()` in subscription-context is a
 * stub that returns true, so it cannot be trusted for this.
 */
export default function NewWorkspacePage() {
  const t = useTranslations('onboarding.workspaceSetup')
  const { user, loading: authLoading } = useAuth()
  const { workspaces, loading: workspaceLoading } = useWorkspace()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const creatingRef = useRef(false)
  const navigatedRef = useRef(false)
  const [limit, setLimit] = useState<LimitInfo | null>(null)
  // Resolved during render, not inside the effect: a string compares by value,
  // so it can join the dependency array without re-arming provisioning.
  const errorMessage = t('error')

  useEffect(() => {
    if (navigatedRef.current) return
    if (authLoading || workspaceLoading || subscriptionLoading) return
    if (!user?.uid) return
    if (creatingRef.current) return

    // Entitled plan, not stored plan: a cancelled Pro subscription keeps its
    // `plan` field, and this has to agree with what the server will decide.
    const entitled = resolveEntitledPlan(
      subscription?.plan,
      subscription?.subscriptionStatus
    )
    const allowance = getPlanLimits(entitled).workspaces

    if (allowance !== null && workspaces.length >= allowance) {
      setLimit({ plan: entitled, limit: allowance, used: workspaces.length })
      return
    }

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
          body: JSON.stringify({
            name: workspaces.length === 0 ? 'My brand' : `Workspace ${workspaces.length + 1}`,
          }),
        })

        if (!createRes.ok) {
          // error-reporting: log-only — the throw below carries the failure;
          // this only decides whether we can name a reason in it.
          const failure = await createRes.json().catch(() => ({}))

          // The authority. If the client's cached subscription said yes and the
          // server says no, the server is right and the user still gets told
          // why rather than a generic toast.
          if (failure?.code === 'workspace_limit_reached') {
            setLimit({
              plan: String(failure.plan ?? 'free'),
              limit: Number(failure.limit ?? 1),
              used: Number(failure.used ?? workspaces.length),
            })
            creatingRef.current = false
            return
          }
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

  if (limit) {
    // Centred rather than page-topped: the (app) layout omits its chrome for
    // this route, so this is the whole viewport, not a panel within a page.
    return (
      <div className="min-h-svh flex items-center justify-center bg-paper px-4">
        <AppEmptyState
          icon={Layers}
          title={t('limitTitle')}
          description={t('limitDescription', { plan: limit.plan, limit: limit.limit })}
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <RaisedButton
                variant="primary"
                onClick={() => {
                  window.location.href = '/pricing'
                }}
                className="px-5 py-2.5 font-sans text-[13px] font-semibold"
              >
                {t('limitUpgrade')}
              </RaisedButton>
              {workspaces.length > 0 && (
                <RaisedButton
                  onClick={() => {
                    window.location.href = `/workspace/${workspaces[0].id}/analytics`
                  }}
                  className="px-5 py-2.5 font-sans text-[13px] font-medium"
                >
                  {t('limitBack')}
                </RaisedButton>
              )}
            </div>
          }
        />
      </div>
    )
  }

  return <BrandedLoading message={t('loading')} />
}
