'use client'

import { useParams } from 'next/navigation'
import { WebhooksPage } from '@/components/webhooks/webhooks-page'

/** This workspace's outbound webhooks. The page itself is `WebhooksPage`. */
export default function WorkspaceWebhooksPage() {
  const { workspaceId } = useParams<{ workspaceId: string }>()
  return <WebhooksPage key={workspaceId} workspaceId={workspaceId} />
}
