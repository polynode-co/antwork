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
  const { user, loading: authLoading } = useAuth()
  const { 
    workspaces,
    currentWorkspace,
    loading: workspaceLoading,
    setCurrentWorkspace
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const pathname = usePathname()
  const workspaceId = params.workspaceId as string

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
    return (
      <div className="flex items-center justify-center h-screen w-screen bg-palette-cream">
        <BrandedLoading />
      </div>
    )
  }

  // Show loading if workspace not found yet
  if (!workspace) {
    return (
      <div className="flex items-center justify-center h-screen w-screen bg-palette-cream">
        <BrandedLoading />
      </div>
    )
  }

  // Check if current route is calendar page
  const isCalendarPage = pathname?.includes('/calendar') || false
  
  return (
    <SidebarProvider>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <div className={`flex flex-1 flex-col ${isCalendarPage ? 'overflow-hidden h-screen' : 'overflow-auto'} w-full pb-16 md:pb-0`}>
          {children}
        </div>
      </SidebarInset>
      <MobileBottomNav />
    </SidebarProvider>
  )
}

