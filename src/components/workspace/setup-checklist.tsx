'use client'

import { useParams } from 'next/navigation'
import { Link } from '@/i18n/routing'
import { ArrowRight, CheckCircle2, Circle, Sparkles } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'

/**
 * Setup-readiness banner on the workspace dashboard.
 *
 * Antwork is only useful once two things are connected:
 *   1. An MCP client (the AI tool that drafts posts).
 *   2. At least one social account (where the posts get published).
 *
 * The `(app)` layout already enforces (1) via a full-screen takeover — so by
 * the time the user lands on the dashboard, MCP is guaranteed connected. We
 * still render that row as a completed step for closure, while nudging on (2).
 *
 * Auto-hides once both are satisfied.
 */
export function SetupChecklist() {
  const params = useParams()
  const workspaceId = params.workspaceId as string

  const { socialAccounts, loading: socialsLoading } = useSocialAccounts()
  const mcpClients = useConnectedClientsPolling('authenticated')

  const mcpReady = (mcpClients?.length ?? 0) > 0
  const socialReady = socialAccounts.length > 0

  // Hide while either data source is still loading on first paint, otherwise
  // we'd flicker the banner before the polls resolve.
  if (mcpClients === null || socialsLoading) return null
  if (mcpReady && socialReady) return null

  return (
    <section className="bg-[#FDFCF9] border border-[#E5E2DC] px-5 py-4 flex flex-col gap-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-full bg-[#FF6D1F]/10 flex items-center justify-center shrink-0">
          <Sparkles className="w-4 h-4 text-[#FF6D1F]" />
        </div>
        <div className="flex flex-col gap-0.5 flex-1 min-w-0">
          <span className="font-sans font-semibold text-[14px] text-[#1A1A1A]">
            Finish setting up your workspace
          </span>
          <p className="font-sans text-[12px] text-[#777777]">
            Connect at least one social account to start publishing what your AI drafts.
          </p>
        </div>
        <Link
          href={`/workspace/${workspaceId}/socials`}
          className="inline-flex items-center gap-1.5 px-3 h-9 bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 text-[#FDFCF9] font-sans font-medium text-[12px] transition-colors shrink-0"
        >
          Connect a social
          <ArrowRight className="w-3 h-3" />
        </Link>
      </div>
      <div className="flex flex-col gap-2 pl-12">
        <ChecklistRow done={mcpReady} label="MCP client connected" />
        <ChecklistRow
          done={socialReady}
          label="At least 1 social account connected"
        />
      </div>
    </section>
  )
}

function ChecklistRow({ done, label }: { done: boolean; label: string }) {
  return (
    <div className="flex items-center gap-2.5">
      {done ? (
        <CheckCircle2 className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
      ) : (
        <Circle className="w-3.5 h-3.5 text-[#999999] shrink-0" />
      )}
      <span
        className={cn(
          'font-sans text-[12px]',
          done ? 'text-[#777777] line-through' : 'text-[#1A1A1A]'
        )}
      >
        {label}
      </span>
    </div>
  )
}
