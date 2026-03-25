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
import { SidebarProvider, SidebarInset, useSidebar } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/navigation/app-sidebar'

/** Auto-collapse sidebar on chat page, restore when leaving */
function SidebarAutoCollapse({ isChatPage }: { isChatPage: boolean }) {
  const { setOpen } = useSidebar()
  const prevWasChatRef = React.useRef(false)

  React.useEffect(() => {
    if (isChatPage && !prevWasChatRef.current) {
      // Entering chat page — collapse
      setOpen(false)
    } else if (!isChatPage && prevWasChatRef.current) {
      // Leaving chat page — expand
      setOpen(true)
    }
    prevWasChatRef.current = isChatPage
  }, [isChatPage, setOpen])

  return null
}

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

  // Check if current route needs full width (calendar, compose, chat pages)
  const isCalendarPage = pathname?.includes('/calendar') || false
  const isComposePage = pathname?.includes('/compose') || false
  const isChatPage = pathname?.includes('/chat') || false
  const isFullWidthPage = isCalendarPage || isComposePage || isChatPage

  // Select page should render without any workspace chrome
  if (isSelectPage) {
    return (
      <WorkspaceErrorBoundary>
        <div className="min-h-screen bg-[#0A0A0A]">
          {children}
        </div>
      </WorkspaceErrorBoundary>
    )
  }

  return (
    <WorkspaceErrorBoundary>
      <SidebarProvider>
        <SidebarAutoCollapse isChatPage={isChatPage} />
        <AppSidebar />
        <SidebarInset className="bg-[#0A0A0A] min-h-svh">
          <div className={`flex flex-1 min-w-0 flex-col ${isFullWidthPage ? 'overflow-hidden h-svh' : 'overflow-auto'} w-full pb-16 md:pb-0`}>
            {isFullWidthPage ? (
              children
            ) : (
              <div className="px-4 sm:px-6 md:px-8 lg:px-16 xl:px-20 2xl:px-24 w-full h-full">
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
