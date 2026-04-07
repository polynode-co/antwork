'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { TourProvider } from '@/contexts/tour-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'
import { WorkspaceRail } from '@/components/navigation/workspace-rail'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { TooltipProvider } from '@/components/ui/tooltip'

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const { currentWorkspace } = useWorkspace()
  const pathname = useSafePathname()
  const isWorkspacePage = pathname?.includes('/workspace/')
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')

  // Show rail only on workspace pages (not onboarding, home, etc.)
  const showRail = isWorkspacePage && !isSelectPage && !!currentWorkspace

  if (!showRail) {
    return <>{children}</>
  }

  return (
    <div className="fixed inset-0 flex h-svh w-full overflow-hidden">
      <TooltipProvider delayDuration={0}>
        <WorkspaceRail />
      </TooltipProvider>
      <div className="flex-1 min-w-0 h-full overflow-hidden flex flex-col">
        {children}
      </div>
    </div>
  )
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <WorkspaceProvider>
        <TourProvider>
          <BackgroundJobsProvider>
            <AppLayoutInner>
              {children}
            </AppLayoutInner>
            <BackgroundJobsTracker />
          </BackgroundJobsProvider>
        </TourProvider>
      </WorkspaceProvider>
    </AuthGuard>
  )
}
