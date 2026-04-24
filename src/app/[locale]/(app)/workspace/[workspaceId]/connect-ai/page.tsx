'use client'

import { useParams, useSearchParams } from 'next/navigation'
import { Suspense } from 'react'
import { ConnectAiScreen } from '@/components/onboarding/connect-ai-screen'

function ConnectAiPageInner() {
  const params = useParams()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const preselectedClientId = searchParams?.get('client') ?? null

  return (
    <ConnectAiScreen
      workspaceId={workspaceId}
      continueHref={`/workspace/${workspaceId}/socials`}
      preselectedClientId={preselectedClientId}
    />
  )
}

export default function ConnectAiPage() {
  return (
    <Suspense>
      <ConnectAiPageInner />
    </Suspense>
  )
}
