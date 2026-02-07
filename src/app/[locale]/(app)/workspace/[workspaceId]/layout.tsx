'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { AppSidebar } from '@/components/navigation/app-sidebar'
import { MobileBottomNav } from '@/components/navigation/mobile-bottom-nav'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { WorkspaceHeader } from '@/components/workspace/workspace-header'
import { WorkspaceErrorBoundary } from '@/components/workspace/workspace-error-boundary'
import { useParams, useRouter } from 'next/navigation'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { CampaignSidebarRenderer } from '@/components/workspace/campaign-sidebar-provider'
import { CampaignSidebarProvider } from '@/components/workspace/campaign-sidebar-provider'
import { GuidedTour } from '@/components/onboarding/guided-tour'

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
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
  
  // Check if we're on plan, review, or select page - these pages will render their own sidebar or don't need it
  const isPlanPage = pathname?.includes('/plan')
  const isReviewPage = pathname?.includes('/review')
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const shouldHideAppSidebar = isPlanPage || isReviewPage || isSelectPage

  useEffect(() => {
    setMounted(true)
  }, [])

  // Find the workspace
  const workspace = workspaces.find(w => w.id === workspaceId)
  
  useEffect(() => {
    // Only set workspace if we don't have a current workspace or it doesn't match
    // This prevents redundant workspace switches when navigating within the same workspace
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

  // Check if current route needs full width (calendar and compose pages)
  const isCalendarPage = pathname?.includes('/calendar') || false
  const isComposePage = pathname?.includes('/compose') || false
  
  // Check if current route uses campaign posts sidebar (plan or review pages)
  const isCampaignPlanOrReviewPage = pathname?.includes('/campaigns/') && (pathname?.includes('/plan') || pathname?.includes('/review')) || false
  
  const isFullWidthPage = isCalendarPage || isComposePage || isCampaignPlanOrReviewPage
  
  // Select page should render without any workspace chrome (sidebar, header, mobile nav)
  if (isSelectPage) {
    return (
      <WorkspaceErrorBoundary>
        <div className="min-h-screen bg-white dark:bg-background">
          {children}
        </div>
      </WorkspaceErrorBoundary>
    )
  }

  return (
    <WorkspaceErrorBoundary>
      <CampaignSidebarProvider>
        <SidebarProvider className="bg-white dark:bg-background">
          {shouldHideAppSidebar ? (
            <CampaignSidebarRenderer />
          ) : (
            <AppSidebar variant="inset" />
          )}
          <SidebarInset className="bg-white dark:bg-background min-w-0">
            {/* Workspace Header - shown for all pages except compose, calendar, plan, and review */}
            {mounted && !isComposePage && !isCalendarPage && !isPlanPage && !isReviewPage && <WorkspaceHeader showCampaignSidebar={shouldHideAppSidebar} />}

            <div className={`flex flex-1 min-w-0 flex-col ${isFullWidthPage ? 'overflow-hidden h-screen' : 'overflow-auto'} w-full pb-16 md:pb-0 bg-white dark:bg-background`}>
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
      </CampaignSidebarProvider>
    </WorkspaceErrorBoundary>
  )
}

