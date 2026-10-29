'use client'

import { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { reportHandledError } from '@/lib/error-reporting'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { toast } from 'sonner'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CONNECT_PARAM, parseConnectIntent } from '@/lib/connections/connect-intent'
import { NETWORKS_PARAM, SETUP_PARAM, firstAccountPath, parseNetworks, parseSetupClient } from '@/lib/connections/first-account-setup'
import { provisionFirstWorkspaceOnce } from '@/lib/provision-first-workspace'

/**
 * Provisions a workspace and drops the user into it.
 *
 * Reached two ways: `/home` sends a brand-new account here to get its first
 * workspace, and the sidebar switcher's "Create workspace" sends everyone else.
 *
 * The one refusal is the signup gate (`lib/signup-gate.ts`): a brand-new
 * account it holds gets a review notice instead of a workspace.
 *
 * There is no plan-limit refusal state, because no plan caps how many workspaces an
 * account may hold. There used to be one, and it was reachable by exactly the
 * people it should never have applied to: the browser's workspace list lags the
 * server, so a brand-new account whose workspace already existed server-side
 * was told "You've used your workspaces" as the very first screen of the
 * product, having used none.
 *
 * **This page only ever provisions a FIRST workspace.** It used to serve the
 * sidebar's "Create workspace" too, and that was the bug: arriving here with
 * workspaces already in hand, it POSTed on mount with a generated name, so the
 * click produced "Workspace 3" with no name, no website and no timezone and no
 * screen in between where any of that could be said. Creating another now goes
 * through `CreateWorkspaceModal`, which writes nothing until Create is pressed.
 *
 * The guard below is also what makes a double mount harmless. Re-entry was
 * defended by a `useRef`, and a remount re-creates one — React's development
 * double-mount alone was enough to create the workspace twice. The request now
 * goes through `provisionFirstWorkspaceOnce`, which keeps one per account
 * across remounts and, under a Web Lock, across tabs; and it sends
 * `provision: true`, which the API answers idempotently inside a transaction
 * (`lib/workspace-provisioning.ts`), so even two requests that do get through
 * make one workspace.
 */
export default function NewWorkspacePage() {
  const t = useTranslations('onboarding.workspaceSetup')
  const { user, loading: authLoading } = useAuth()
  const { workspaces, loading: workspaceLoading } = useWorkspace()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const [held, setHeld] = useState(false)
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

    // Someone already has a workspace, so nothing here is theirs to do. Nothing
    // links here in that state any more; this is the belt to that braces, and
    // it is what stops the page ever silently creating again.
    if (workspaces.length > 0) {
      navigatedRef.current = true
      window.location.href = `/workspace/${workspaces[0].id}/dashboard`
      return
    }

    creatingRef.current = true
    const needsFreePlan = !subscription || subscription.plan === 'free'

    const provisionWorkspace = async () => {
      try {
        // Server-side rather than a client Firestore write, so that both entry
        // paths land on one implementation and the first-workspace case can be
        // made idempotent against the MCP side creating it first.
        //
        // Through `provisionFirstWorkspaceOnce`: a remount (the ref above does
        // not survive one) or a second tab that picked up the same sign-in
        // waits for this request and reuses its answer instead of sending its
        // own. The second tab of an email-link signup did exactly that on
        // 2026-10-29 and got a second workspace.
        const outcome = await provisionFirstWorkspaceOnce(user.uid, async () => {
          const createToken = await user.getIdToken()
          const createRes = await fetch('/api/workspaces', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${createToken}`,
            },
            // No name: `provision: true` takes the default from
            // `lib/workspace-provisioning.ts`, which is also what the agent
            // service gets when it provisions from the OAuth token exchange.
            body: JSON.stringify({ provision: true }),
          })
          // error-reporting: log-only — a failure is decided on below; this
          // only decides whether we can name a reason in it.
          const body = await createRes.json().catch(() => ({}))
          return createRes.ok && typeof body.workspaceId === 'string'
            ? { ok: true as const, workspaceId: body.workspaceId }
            : { ok: false as const, status: createRes.status, error: body.error, code: body.code }
        })

        if (!outcome.ok) {
          // Held for review by the signup gate: expected, recorded server-side.
          if (outcome.code === 'SIGNUP_HELD') {
            setHeld(true)
            return
          }
          throw new Error(outcome.error || 'Failed to create workspace')
        }
        const { workspaceId } = outcome

        if (needsFreePlan) {
          try {
            const token = await user.getIdToken()
            await fetch('/api/user/activate-free-plan', {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            })
          } catch (e) {
            // Reported: silent, and it decides whether a brand-new account
            // gets its free-plan allowance at all.
            reportHandledError(e, 'workspace_new.activate_free_plan')
          }
        }

        navigatedRef.current = true
        // Connections, not the dashboard. A workspace this new has no accounts
        // and no posts, so every number on the dashboard would be a dash —
        // which is exactly what new sign-ups landed on. Connections is
        // the only page with something on it for them to do.
        //
        // `?connect=<platform>`, forwarded by /home, rides along so Connections
        // starts that platform's connect (see `connect-intent.ts`). Read off
        // `window.location` rather than `useSearchParams`, which would need a
        // Suspense boundary for one value read once.
        const search = new URLSearchParams(window.location.search)
        // The consent page's first-account step, forwarded by /home: the
        // workspace exists now, so the step can run.
        const setupClient = parseSetupClient(search.get(SETUP_PARAM))
        if (setupClient) {
          window.location.assign(firstAccountPath(setupClient, undefined, undefined, undefined, true, parseNetworks(search.get(NETWORKS_PARAM))))
          return
        }
        const connect = parseConnectIntent(search.get(CONNECT_PARAM))
        window.location.href = `/workspace/${workspaceId}/connections${
          connect ? `?${CONNECT_PARAM}=${connect}` : ''
        }`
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

  if (held) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-paper px-4">
        <div className="flex max-w-[440px] flex-col gap-2 text-center">
          <h1 className="font-sans text-[20px] font-semibold text-ink">{t('held.title')}</h1>
          <p className="font-sans text-[14px] leading-[21px] text-ink-soft">{t('held.body')}</p>
        </div>
      </div>
    )
  }

  return <BrandedLoading message={t('loading')} />
}
