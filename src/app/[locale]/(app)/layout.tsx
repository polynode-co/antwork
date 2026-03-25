'use client'

import { AuthGuard } from '@/components/auth/auth-guard'
import { WorkspaceProvider } from '@/contexts/workspace-context'
import { TourProvider } from '@/contexts/tour-context'
import { BackgroundJobsProvider } from '@/contexts/background-jobs-context'
import { BackgroundJobsTracker } from '@/components/ui/background-jobs-tracker'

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
