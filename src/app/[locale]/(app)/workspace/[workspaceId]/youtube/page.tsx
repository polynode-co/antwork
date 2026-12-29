'use client'

import { Suspense } from 'react'
import { notFound, useParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context'
import { YouTubeReviewPage } from '@/components/youtube/review-page'
import { BrandedLoading } from '@/components/ui/branded-loading'

/** Ready for YouTube (`?video=` opens one of them). Not there while the page is switched off. */
export default function WorkspaceYouTubePage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const { access } = useAuth()
  if (!access.youtubePage) notFound()
  return (
    <Suspense fallback={<BrandedLoading />}>
      <YouTubeReviewPage key={workspaceId} workspaceId={workspaceId} />
    </Suspense>
  )
}
