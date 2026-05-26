'use client'

import React, { useEffect, useState } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { WorkspaceErrorBoundary } from '@/components/workspace/workspace-error-boundary'
import { useParams, useRouter } from 'next/navigation'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { GuidedTour } from '@/components/onboarding/guided-tour'
import { SetupChecklist } from '@/components/workspace/setup-checklist'
import { TooltipProvider } from '@/components/ui/tooltip'
import { SidebarProvider, SidebarInset } from '@/components/ui/sidebar'
import { AppSidebar } from '@/components/navigation/app-sidebar'

function WorkspaceLayoutInner({ children }: { children: React.ReactNode }) {
  const [mounted, setMounted] = useState(false)
  const { user, loading: authLoading } = useAuth()
  const {
    workspaces,
    currentWorkspace,
    loading: workspaceLoading,
    setCurrentWorkspace,
  } = useWorkspace()
  const params = useParams()
  const router = useRouter()
  const pathname = useSafePathname()
  const workspaceId = params.workspaceId as string

  // OAuth select renders without workspace chrome (full-page experience).
  const isSelectPage = pathname?.includes('/socials/') && pathname?.includes('/select')

  useEffect(() => {
    setMounted(true)
  }, [])

  const workspace = workspaces.find((w) => w.id === workspaceId)

  useEffect(() => {
    if (
      mounted &&
      !authLoading &&
      !workspaceLoading &&
      workspace &&
      currentWorkspace?.id !== workspaceId
    ) {
      setCurrentWorkspace(workspace)
    }
  }, [
    mounted,
    authLoading,
    workspaceLoading,
    workspaceId,
    workspace,
    currentWorkspace?.id,
    setCurrentWorkspace,
  ])

  useEffect(() => {
    if (mounted && !authLoading && !user) {
      router.push('/home')
    }
  }, [mounted, authLoading, user, router])

  if (!mounted || authLoading || workspaceLoading) {
    return <BrandedLoading />
  }

  if (!workspace) {
    return <BrandedLoading />
  }

  if (isSelectPage) {
    return (
      <WorkspaceErrorBoundary>
        <div className="min-h-screen bg-[#FDFCF9]">{children}</div>
      </WorkspaceErrorBoundary>
    )
  }

  return (
    <WorkspaceErrorBoundary>
      {/* `!min-h-0` is intentional: shadcn's SidebarProvider hard-codes
          `min-h-svh`, and our `tailwind-merge` (v1.14) predates svh viewport
          units, so the merge keeps both classes and `min-h-svh` wins in the
          generated CSS — which forces the provider to ≥100svh, overflowing
          AppLayout's (viewport − topbar) flex slot and getting clipped by
          the outer `overflow-hidden`. The `!` forces `min-h-0` to override
          via !important. Drop the `!` once we upgrade tailwind-merge. */}
      <SidebarProvider className="!min-h-0 h-full flex-1 overflow-hidden">
        <AppSidebar />
        <SidebarInset className="bg-[#FDFCF9] min-h-0 h-full overflow-auto rounded-tr-2xl">
          {children}
        </SidebarInset>
        <GuidedTour />
        <SetupChecklist />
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
