'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { AppSidebar } from '@/components/navigation/app-sidebar'
import { MobileBottomNav } from '@/components/navigation/mobile-bottom-nav'
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { useParams, useRouter, usePathname } from 'next/navigation'

export default function WorkspaceLayout({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  const [pathname, setPathname] = useState<string | null>(null)
  const { user, loading: authLoading } = useAuth()
  const { 
    workspaces,
    currentWorkspace,
    loading: workspaceLoading,
    setCurrentWorkspace
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  // Safely get pathname after mount to avoid SSR/ErrorBoundary issues
  const pathnameHook = usePathname()

  useEffect(() => {
    setMounted(true)
    // Set pathname after mount to avoid issues during SSR or error recovery
    if (pathnameHook) {
      setPathname(pathnameHook)
    }
  }, [pathnameHook])

  // Update pathname when it changes
  useEffect(() => {
    if (mounted && pathnameHook) {
      setPathname(pathnameHook)
    }
  }, [mounted, pathnameHook])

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

  // Check if current route needs full width (calendar only - compose now uses normal flow)
  const isCalendarPage = pathname?.includes('/calendar') || false
  
  // Check if current route uses campaign posts sidebar (plan or review pages)
  const isCampaignPlanOrReviewPage = pathname?.includes('/campaigns/') && (pathname?.includes('/plan') || pathname?.includes('/review')) || false
  
  return (
    <SidebarProvider>
      {!isCampaignPlanOrReviewPage && <AppSidebar variant="inset" />}
      <SidebarInset>
        <div className={`flex flex-1 flex-col ${isCalendarPage || isCampaignPlanOrReviewPage ? 'overflow-hidden h-screen' : 'overflow-auto'} w-full pb-16 md:pb-0`}>
          {isCalendarPage ? (
            children
          ) : isCampaignPlanOrReviewPage ? (
            // Campaign plan/review pages have their own sidebar, so no extra padding
            children
          ) : (
            <div className="px-16 xl:px-20 2xl:px-24 w-full h-full">
              {children}
            </div>
          )}
        </div>
      </SidebarInset>
      {!isCampaignPlanOrReviewPage && <MobileBottomNav />}
    </SidebarProvider>
  )
}

