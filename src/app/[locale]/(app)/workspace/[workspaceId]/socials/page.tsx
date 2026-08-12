'use client'

import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'

// Read-write socials surface. The workspace dashboard shows a read-only grid
// of connected accounts; this page is where users actually connect new ones
// and manage existing connections (reconnect, disconnect, view sync status).
export default function SocialsPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-[#FDFCF9]">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#FDFCF9] text-[#1A1A1A]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 md:px-10 py-5 md:py-6 flex flex-col gap-5">
        <header className="flex items-baseline justify-between gap-4 flex-wrap">
          <h1 className="font-sans font-semibold text-[#1A1A1A] text-[18px] tracking-[-0.005em]">
            Socials
          </h1>
        </header>
        <SocialsTab workspaceId={workspaceId} hideHeader />
      </div>
    </div>
  )
}
