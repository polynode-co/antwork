'use client'

import { Suspense } from 'react'
import { useParams } from 'next/navigation'
import { SlackPage } from '@/components/slack/slack-page'

/** This workspace's Slack connection. The page itself is `SlackPage`. */
export default function WorkspaceSlackPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  // `SlackPage` reads `?slack=` (back from Slack's install page).
  return (
    <Suspense>
      <SlackPage key={workspaceId} workspaceId={workspaceId} />
    </Suspense>
  )
}
