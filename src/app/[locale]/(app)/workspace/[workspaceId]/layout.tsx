'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { MobileBottomNav } from '@/components/navigation/mobile-bottom-nav'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { WorkspaceHeader } from '@/components/workspace/workspace-header'
import { WorkspaceErrorBoundary } from '@/components/workspace/workspace-error-boundary'
import { useParams, useRouter } from 'next/navigation'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { CampaignSidebarRenderer } from '@/components/workspace/campaign-sidebar-provider'
import { CampaignSidebarProvider, useCampaignSidebarActive } from '@/components/workspace/campaign-sidebar-provider'
// import { GuidedTour } from '@/components/onboarding/guided-tour' // Temporarily disabled — tour is outdated
import { TooltipProvider } from '@/components/ui/tooltip'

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

  // Check if we're on review or select page via pathname
  const isReviewPage = pathname?.includes('/review')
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

  const isCampaignReviewPage = pathname?.includes('/campaigns/') && pathname?.includes('/review') || false
  const isFullWidthPage = isCalendarPage || isComposePage || isChatPage || isCampaignReviewPage || hasCampaignSidebar

  // Select page should render without any workspace chrome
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
      <div className="flex flex-col min-h-svh w-full bg-white dark:bg-background">
        {/* Campaign sidebar for review/bulk edit pages */}
        {(hasCampaignSidebar || isReviewPage) && (
          <CampaignSidebarRenderer />
        )}

        {/* Header - shown for all pages except select */}
        {mounted && <WorkspaceHeader />}

        <div className={`flex flex-1 min-w-0 flex-col ${isFullWidthPage ? 'overflow-hidden h-[calc(100svh-3.5rem)]' : 'overflow-auto'} w-full pb-16 md:pb-0 bg-white dark:bg-background`}>
          {isFullWidthPage ? (
            children
          ) : (
            <div className="px-4 sm:px-6 md:px-8 lg:px-16 xl:px-20 2xl:px-24 w-full h-full">
              {children}
            </div>
          )}
        </div>

        <MobileBottomNav />
        {/* <GuidedTour /> — Temporarily disabled — tour is outdated */}
      </div>
    </WorkspaceErrorBoundary>
  )
}

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={0}>
      <CampaignSidebarProvider>
        <WorkspaceLayoutInner>{children}</WorkspaceLayoutInner>
      </CampaignSidebarProvider>
    </TooltipProvider>
  )
}
