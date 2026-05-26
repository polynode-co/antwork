'use client'

import { ConnectAiScreen } from '@/components/onboarding/connect-ai-screen'
import { useWorkspace } from '@/contexts/workspace-context'
import { BrandedLoading } from '@/components/ui/branded-loading'

/**
 * Standalone connect-AI screen, reachable from the SetupChecklist's "Connect
 * your AI" step. Connecting is no longer gated — this is an optional surface a
 * user visits to wire Antwork into Claude/Cursor/etc. "Done →" sends them back
 * to their dashboard.
 */
export default function ConnectAiPage() {
  const { currentWorkspace, loading } = useWorkspace()

  if (loading) return <BrandedLoading />

  const workspaceId = currentWorkspace?.id ?? ''
  return (
    <ConnectAiScreen
      workspaceId={workspaceId}
      continueHref={workspaceId ? `/workspace/${workspaceId}/dashboard` : '/home'}
    />
  )
}
