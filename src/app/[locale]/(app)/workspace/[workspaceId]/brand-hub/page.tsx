'use client'

import { useParams, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { BrandedLoading } from '@/components/ui/branded-loading'

// Brand Hub content now lives in the WorkspaceSettingsModal.
// This page redirects to the workspace chat for any old bookmarks/links.
export default function BrandHubPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  useEffect(() => {
    router.replace(`/workspace/${workspaceId}/compose`)
  }, [router, workspaceId])

  return (
    <div className="flex items-center justify-center h-full w-full">
      <BrandedLoading />
    </div>
  )
}
