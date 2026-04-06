'use client'

import { useParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { SocialsTab } from '@/components/brand-hub/socials-tab'
import { BrandedLoading } from '@/components/ui/branded-loading'

export default function SocialsPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading } = useWorkspace()

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-[#0A0A0A]">
      <div className="max-w-7xl mx-auto px-6 py-6 md:px-8 md:py-8">
        <SocialsTab workspaceId={workspaceId} />
      </div>
    </div>
  )
}
