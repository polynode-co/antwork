'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { TooltipProvider } from '@/components/ui/tooltip'
import { BlackFridayAppStrip } from '@/components/promo/black-friday'
import { HolidayTopBar } from '@/components/promo/holiday'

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

export function AppLayoutClient({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <WorkspaceProvider>
        <BackgroundJobsProvider>
          <AppLayoutInner>{children}</AppLayoutInner>
          <BackgroundJobsTracker />
        </BackgroundJobsProvider>
      </WorkspaceProvider>
    </AuthGuard>
  )
}
