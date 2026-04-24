'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { TourProvider } from '@/contexts/tour-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'

// WorkspaceRail removed — multi-workspace UX is hidden in the AI-first model.
// The data model still scopes by workspace, but every user has exactly one
// auto-resolved tenant; surfacing it as switchable chrome added confusion.
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <WorkspaceProvider>
        <TourProvider>
          <BackgroundJobsProvider>
            {children}
            <BackgroundJobsTracker />
          </BackgroundJobsProvider>
        </TourProvider>
      </WorkspaceProvider>
    </AuthGuard>
  )
}
