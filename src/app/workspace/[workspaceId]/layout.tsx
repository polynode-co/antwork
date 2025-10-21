'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { AppSidebar } from '@/components/navigation/app-sidebar'
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { useParams, useRouter, usePathname } from 'next/navigation'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Separator } from '@/components/ui/separator'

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
  
  // Get page title based on pathname
  const getPageTitle = () => {
    if (pathname?.endsWith('/dashboard')) return 'Dashboard'
    if (pathname?.endsWith('/brand-profile')) return 'Brand Profile'
    if (pathname?.endsWith('/calendar')) return 'Calendar'
    if (pathname?.endsWith('/campaigns')) return 'Campaigns'
    if (pathname?.endsWith('/socials')) return 'Social Connections'
    if (pathname?.endsWith('/settings')) return 'Settings'
    if (pathname?.endsWith('/support')) return 'Support'
    return 'Workspace'
  }

  // Get page description based on pathname
  const getPageDescription = () => {
    if (pathname?.endsWith('/dashboard')) return currentWorkspace?.description || 'Workspace overview and metrics'
    if (pathname?.endsWith('/brand-profile')) return 'Define your brand identity for personalized AI content'
    if (pathname?.endsWith('/calendar')) return 'Schedule and manage your content'
    if (pathname?.endsWith('/campaigns')) return 'Organize your content with campaigns'
    if (pathname?.endsWith('/socials')) return 'Connect and manage your social media accounts'
    if (pathname?.endsWith('/settings')) return 'Manage your account, privacy, billing, and notification preferences'
    if (pathname?.endsWith('/support')) return 'Get help from our support team'
    return ''
  }

  // Get icon from name
  const getIcon = (name: string) => {
    if (name.length <= 2) return name.toUpperCase()
    return name.substring(0, 1).toUpperCase()
  }
  
  useEffect(() => {
    // Only set workspace if we don't have a current workspace or it doesn't match
    if (mounted && !authLoading && !workspaceLoading && workspace) {
      if (!currentWorkspace || currentWorkspace.id !== workspaceId) {
        setCurrentWorkspace(workspace)
      }
    }
  }, [mounted, authLoading, workspaceLoading, workspaceId, workspace, currentWorkspace, setCurrentWorkspace])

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

  return (
    <SidebarProvider>
      <AppSidebar variant="inset" />
      <SidebarInset>
        <header className="flex h-16 shrink-0 items-center gap-2 px-4 bg-sidebar">
          <SidebarTrigger className="-ml-1 border-0 shadow-none hover:bg-transparent" />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <div className="flex items-center gap-3 flex-1">
            {currentWorkspace && (
              <>
                <Avatar className="w-8 h-8">
                  {currentWorkspace.logoUrl ? (
                    <AvatarImage src={currentWorkspace.logoUrl} alt={currentWorkspace.name} />
                  ) : null}
                  <AvatarFallback className="bg-palette-blue text-white font-bold text-sm">
                    {getIcon(currentWorkspace.name)}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col">
                  <h1 className="text-lg font-semibold text-sidebar-foreground">
                    {currentWorkspace.name} {getPageTitle()}
                  </h1>
                  <p className="text-xs text-sidebar-foreground/60">
                    {getPageDescription()}
                  </p>
                </div>
              </>
            )}
          </div>
        </header>
        <div className="flex flex-1 flex-col overflow-auto">
          <div className="flex-1 px-4 py-6">
            {children}
          </div>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

