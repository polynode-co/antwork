'use client'

import { Suspense, useMemo } from 'react'
import { useParams, useSearchParams } from 'next/navigation'
import { YouTubeApprovalPage } from '@/components/posts/youtube-approval-page'

function Inner() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  const params = useSearchParams()
  const raw = params.get('posts') ?? ''
  const postIds = useMemo(() => raw.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 25), [raw])
  return <YouTubeApprovalPage key={`${workspaceId}:${raw}`} workspaceId={workspaceId} postIds={postIds} />
}

/** Approve in Antwork: YouTube uploads waiting for the channel owner's yes (`?posts=a,b`). */
export default function WorkspaceYouTubeApprovalPage() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  )
}
