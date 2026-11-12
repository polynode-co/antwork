'use client'

import { useParams } from 'next/navigation'
import { WebhookDetail } from '@/components/webhooks/webhook-detail'

/** One webhook: its deliveries, signing secret and controls. The page itself is `WebhookDetail`. */
export default function WorkspaceWebhookPage() {
  const { workspaceId, webhookId } = useParams<{ workspaceId: string; webhookId: string }>()
  return <WebhookDetail key={`${workspaceId}:${webhookId}`} workspaceId={workspaceId} webhookId={webhookId} />
}
