'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'
import { TopBar } from '@/components/navigation/top-bar'
import { WorkspaceRail } from '@/components/navigation/workspace-rail'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { TooltipProvider } from '@/components/ui/tooltip'

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const { currentWorkspace } = useWorkspace()
  const pathname = useSafePathname()

  // Pages that render full-bleed without the standard top bar: OAuth selector,
  // workspace provisioning, home redirect, the connect-AI screen.
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const isWorkspaceNew = pathname?.includes('/workspace/new')
  const isHome = pathname === '/home' || pathname?.endsWith('/home') || false
  const isConnectAi = pathname === '/connect-ai' || pathname?.endsWith('/connect-ai') || false
  const isWorkspacePage = pathname?.includes('/workspace/') ?? false

  // Connecting an AI is no longer a gate — users land straight in their
  // workspace and the floating SetupChecklist nudges them through connect AI →
  // connect socials → first post. The connect-AI screen lives at /connect-ai,
  // reachable from that checklist.
  const showTopBar =
    !!currentWorkspace && !isSelectPage && !isWorkspaceNew && !isHome && !isConnectAi
  // Workspace pages render their own AppSidebar inside the workspace layout;
  // /home, /billing, and other user-level pages keep just the top bar.
  const showRail = showTopBar && isWorkspacePage

  if (!showTopBar) {
    return <>{children}</>
  }

  return (
    <TooltipProvider delayDuration={0}>
      <div className="flex flex-row h-svh w-full overflow-hidden bg-[#F0ECE3]">
        {showRail && <WorkspaceRail />}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
          <TopBar />
          <div className="flex-1 min-w-0 overflow-hidden flex flex-col">{children}</div>
        </div>
      </div>
    </TooltipProvider>
  )
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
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
