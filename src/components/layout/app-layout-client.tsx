'use client'

import { useEffect, useRef } from 'react'
import { AuthGuard } from '@/components/auth/auth-guard'
import { useAuth } from '@/components/auth/auth-context'
import { WorkspaceProvider, startWorkspaceReads } from '@/contexts/workspace-context'
import { prefetchWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import { workspaceIdInPath } from '@/lib/workspaces/workspace-id-in-path'
import { prefetchTrialStatus } from '@/lib/billing/trial-status-client'
import { prefetchConnectedClients } from '@/lib/connected-clients-head-start'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BlackFridayAppStrip } from '@/components/promo/black-friday'
import { HolidayTopBar } from '@/components/promo/holiday'

// The auth provider reads the profile through this chunk, loaded on first use
// so public pages go without it. Every page under this layout needs it, so it
// starts with the layout's own code rather than after the auth check.
if (typeof window !== 'undefined') {
  import('@/lib/profile-store').catch(() => {
    // error-reporting: log-only — a head start; the provider imports it again and reports a failure.
  })
}

export function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const { currentWorkspace } = useWorkspace()
  const pathname = useSafePathname()

  // Pages that render full-bleed without the workspace chrome: OAuth selector,
  // workspace provisioning, home redirect.
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const isWorkspaceNew = pathname?.includes('/workspace/new')
  // The /home redirect, not the workspace's own Home page at /workspace/:id/home.
  const isHome =
    (pathname === '/home' || pathname?.endsWith('/home') || false) && !pathname?.includes('/workspace/')
  // Connecting an AI is not a gate. New accounts land on Connections, which is
  // the setup surface — there is no separate wizard, checklist or tour any
  // more, so nothing here blocks navigation.
  const showChrome =
    !!currentWorkspace && !isSelectPage && !isWorkspaceNew && !isHome

  // One tree shape with or without the chrome, so `children` stays at the same
  // place when the workspace arrives. Returning a bare fragment until then made
  // React remount the page on every full load (#3486): the first, invisible
  // mount spent one-shot work (the abandoned-connect notice on
  // /setup/first-account) and every view event fired twice. Without the chrome
  // the wrappers are `display: contents`, so they add no box.
  return (
    <TooltipProvider delayDuration={0}>
      <div className={showChrome ? 'flex flex-row h-svh w-full overflow-hidden bg-shell' : 'contents'}>
        <div className={showChrome ? 'flex-1 min-w-0 flex flex-col overflow-hidden' : 'contents'}>
          {showChrome ? <BlackFridayAppStrip /> : null}
          {showChrome ? <HolidayTopBar placement="app" /> : null}
          {children}
        </div>
      </div>
    </TooltipProvider>
  )
}

/**
 * Starts the reads a workspace page waits on as soon as the user is known,
 * once per page load: the workspace list, the posts, the connected accounts
 * and the trial status. Outside the auth guard on purpose, since nothing
 * under the guard mounts until the subscription has answered, and these used
 * to start only then, one after another. The providers and pages take the
 * answers when they ask (`startWorkspaceReads`, `prefetchWorkspaceAccounts`,
 * `prefetchTrialStatus`).
 */
function WorkspaceReadsHeadStart() {
  const { user } = useAuth()
  const pathname = useSafePathname()
  const started = useRef(false)
  useEffect(() => {
    if (started.current || !user || pathname === null) return
    started.current = true
    const workspaceId = workspaceIdInPath(pathname)
    const onConnections = pathname.endsWith('/connections')
    startWorkspaceReads(user.uid, workspaceId, { glanceFirst: onConnections })
    if (onConnections) prefetchConnectedClients(user)
    if (workspaceId) {
      prefetchWorkspaceAccounts(user, workspaceId)
      prefetchTrialStatus(user)
    }
  }, [user, pathname])
  return null
}

export function AppLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <>
    <WorkspaceReadsHeadStart />
    <AuthGuard>
      <WorkspaceProvider>
        <BackgroundJobsProvider>
          <AppLayoutInner>{children}</AppLayoutInner>
          <BackgroundJobsTracker />
        </BackgroundJobsProvider>
      </WorkspaceProvider>
    </AuthGuard>
    </>
  )
}
