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
    <div className="flex-1 overflow-auto bg-white dark:bg-background">
      <div className="w-full py-6 md:py-8 px-4 md:px-6">
        <SocialsTab workspaceId={workspaceId} />
      </div>
    </div>
  )
}
