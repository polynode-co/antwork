'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'
import { TopBar } from '@/components/navigation/top-bar'
import { WorkspaceRail } from '@/components/navigation/workspace-rail'
import { ConnectAiScreen } from '@/components/onboarding/connect-ai-screen'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { TooltipProvider } from '@/components/ui/tooltip'

function AppLayoutInner({ children }: { children: React.ReactNode }) {
  const { currentWorkspace } = useWorkspace()
  const pathname = useSafePathname()

  // Pages that render full-bleed without the standard top bar: OAuth selector,
  // workspace provisioning, home redirect.
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const isWorkspaceNew = pathname?.includes('/workspace/new')
  const isHome = pathname === '/home' || pathname?.endsWith('/home') || false
  const isWorkspacePage = pathname?.includes('/workspace/') ?? false

  // Gate workspace pages on having ≥1 MCP client connected. Holds at a
  // loading state until the first poll resolves so we don't flash the connect
  // screen at users who already have an AI hooked up.
  const connectedClients = useConnectedClientsPolling('authenticated')
  const aiCheckPending = connectedClients === null
  const hasConnectedAi = (connectedClients?.length ?? 0) > 0
  const shouldGate = isWorkspacePage && !isSelectPage && !hasConnectedAi

  const showTopBar =
    !!currentWorkspace && !isSelectPage && !isWorkspaceNew && !isHome && !shouldGate
  // Workspace pages render their own AppSidebar inside the workspace layout;
  // /home, /billing, and other user-level pages keep just the top bar.
  const showRail = showTopBar && isWorkspacePage

  if (shouldGate) {
    if (aiCheckPending) return <BrandedLoading />
    const workspaceId = currentWorkspace?.id ?? ''
    return (
      <ConnectAiScreen
        workspaceId={workspaceId}
        continueHref={workspaceId ? `/workspace/${workspaceId}/dashboard` : '/home'}
        requireConnection
      />
    )
  }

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
