'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { MobileBottomNav } from '@/components/navigation/mobile-bottom-nav'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { WorkspaceErrorBoundary } from '@/components/workspace/workspace-error-boundary'
import { useParams, useRouter } from 'next/navigation'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { GuidedTour } from '@/components/onboarding/guided-tour'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/navigation/app-sidebar'

/** Auto-collapse sidebar on chat page, restore when leaving */

function WorkspaceLayoutInner({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  const { user, loading: authLoading } = useAuth()
  const {
    workspaces,
    currentWorkspace,
    loading: workspaceLoading,
    setCurrentWorkspace
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const pathname = useSafePathname()
  const workspaceId = params.workspaceId as string

  // Check if we're on review or select page via pathname
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const isConnectAiPage = pathname?.includes('/connect-ai')

  useEffect(() => {
    setMounted(true)
  }, [])

  // Find the workspace
  const workspace = workspaces.find(w => w.id === workspaceId)

  useEffect(() => {
    if (mounted && !authLoading && !workspaceLoading && workspace && currentWorkspace?.id !== workspaceId) {
      setCurrentWorkspace(workspace)
    }
  }, [mounted, authLoading, workspaceLoading, workspaceId, workspace, currentWorkspace?.id, setCurrentWorkspace])

  // Redirect to home if not logged in
  useEffect(() => {
    if (mounted && !authLoading && !user) {
      router.push('/home')
    }
  }, [mounted, authLoading, user, router])

  // Show loading while setting up
  if (!mounted || authLoading || workspaceLoading) {
    return <BrandedLoading />
  }

  // Show loading if workspace not found yet
  if (!workspace) {
    return <BrandedLoading />
  }

  // Check if current route needs full width (calendar, compose pages)
  const isCalendarPage = pathname?.includes('/calendar') || false
  const isComposePage = pathname?.includes('/compose') || false
  const isFullWidthPage = isCalendarPage || isComposePage

  // Select page and connect-ai onboarding should render without any workspace chrome
  if (isSelectPage || isConnectAiPage) {
    return (
      <WorkspaceErrorBoundary>
        <div className="min-h-screen bg-[#FDFCF9]">
          {children}
        </div>
      </WorkspaceErrorBoundary>
    )
  }

  return (
    <WorkspaceErrorBoundary>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="bg-[#FDFCF9] min-h-svh">
          <div className={`flex flex-1 min-w-0 flex-col ${isFullWidthPage ? 'overflow-hidden h-svh' : 'overflow-auto'} w-full pb-16 md:pb-0 bg-[#FDFCF9]`}>
            {isFullWidthPage ? (
              children
            ) : (
              <div className="w-full h-full bg-[#FDFCF9]">
                {children}
              </div>
            )}
          </div>
        </SidebarInset>
        <MobileBottomNav />
        <GuidedTour />
      </SidebarProvider>
    </WorkspaceErrorBoundary>
  )
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={0}>
      <WorkspaceLayoutInner>{children}</WorkspaceLayoutInner>
    </TooltipProvider>
  )
}
