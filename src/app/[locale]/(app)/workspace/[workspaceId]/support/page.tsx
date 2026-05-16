'use client'

import { useParams, useRouter } from 'next/navigation'
import { useEffect } from 'react'
import { BrandedLoading } from '@/components/ui/branded-loading'

// Support is now a modal in the workspace header.
// This page redirects for any old bookmarks/links.
export default function SupportPage() {
  const params = useParams()
  const router = useRouter()
  const workspaceId = params.workspaceId as string

  useEffect(() => {
    router.replace(`/workspace/${workspaceId}/dashboard`)
  }, [router, workspaceId])

  return (
    <div className="flex items-center justify-center h-full w-full">
      <BrandedLoading />
    </div>
  )
}
