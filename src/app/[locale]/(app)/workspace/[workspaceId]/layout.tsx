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
import { CampaignSidebarProvider, useCampaignSidebarActive } from '@/components/workspace/campaign-sidebar-provider'
import { GuidedTour } from '@/components/onboarding/guided-tour'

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

  // Check if campaign sidebar is active (set by pages like bulk edit, review)
  const hasCampaignSidebar = useCampaignSidebarActive()

  // Check if we're on review or select page via pathname (for pages that need it before sidebar props are set)
  const isReviewPage = pathname?.includes('/review')
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')
  const isBulkEditPage = pathname?.includes('/posts/edit')

  // Hide AppSidebar when campaign sidebar is active OR on known custom-sidebar pages
  const shouldHideAppSidebar = hasCampaignSidebar || isReviewPage || isBulkEditPage || isSelectPage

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

  // Check if current route needs full width (calendar, compose, agent pages)
  const isCalendarPage = pathname?.includes('/calendar') || false
  const isComposePage = pathname?.includes('/compose') || false
  const isAgentPage = pathname?.includes('/agent') || false

  // Check if current route uses campaign posts sidebar (review page)
  const isCampaignReviewPage = pathname?.includes('/campaigns/') && pathname?.includes('/review') || false

  const isFullWidthPage = isCalendarPage || isComposePage || isAgentPage || isCampaignReviewPage || hasCampaignSidebar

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
      <SidebarProvider className="bg-white dark:bg-background">
        {shouldHideAppSidebar ? (
          <CampaignSidebarRenderer />
        ) : (
          <AppSidebar variant="inset" />
        )}
        <SidebarInset className="bg-white dark:bg-background min-w-0">
          {/* Workspace Header - shown for all pages except compose, calendar, agent, review, and campaign sidebar pages */}
          {mounted && !isComposePage && !isCalendarPage && !isAgentPage && !isReviewPage && !hasCampaignSidebar && <WorkspaceHeader showCampaignSidebar={shouldHideAppSidebar} />}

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
    </WorkspaceErrorBoundary>
  )
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <CampaignSidebarProvider>
      <WorkspaceLayoutInner>{children}</WorkspaceLayoutInner>
    </CampaignSidebarProvider>
  )
}
