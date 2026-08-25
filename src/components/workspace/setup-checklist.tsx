'use client'

import { useEffect, useMemo, useState } from 'react'
import { Link } from '@/i18n/routing'
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  ListChecks,
  Sparkles,
  X,
} from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { cn } from '@/lib/utils'

/**
 * Floating setup guide — a Stripe-style stepped checklist that walks a new
 * workspace through the three things Antwork needs before content flows:
 *   1. Connect an AI (the MCP client that drafts posts).
 *   2. Connect a social account (where posts get published).
 *   3. Publish a first post.
 *
 * Connecting an AI is no longer a hard gate (the `(app)` layout used to take
 * the whole screen over). Users land straight in the dashboard; this card
 * nudges them through the rest. Fixed bottom-right with a progress bar,
 * accordion sections (one open at a time), and minimize / close / dismiss
 * controls. View state (expanded / minimized / closed-to-pill) and a permanent
 * dismissal persist per workspace in localStorage so it doesn't nag on reload.
 */

type View = 'expanded' | 'minimized' | 'closed'

const lsKey = (workspaceId: string) => `antwork_setup_guide_${workspaceId}`

function readView(workspaceId: string): { view: View; dismissed: boolean } {
  if (typeof window === 'undefined') return { view: 'expanded', dismissed: false }
  try {
    const raw = window.localStorage.getItem(lsKey(workspaceId))
    if (raw) return JSON.parse(raw)
  } catch {
    // error-reporting: log-only — localStorage may be blocked, and an
    // unreadable value falls through to the default view below.
  }
  return { view: 'expanded', dismissed: false }
}

function writeView(workspaceId: string, value: { view: View; dismissed: boolean }) {
  try {
    window.localStorage.setItem(lsKey(workspaceId), JSON.stringify(value))
  } catch {
    // error-reporting: log-only — localStorage may be blocked; the checklist
    // state simply does not persist across reloads.
  }
}

export function SetupChecklist() {
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const workspaceId = currentWorkspace?.id ?? ''

  const { socialAccounts, loading: socialsLoading } = useSocialAccounts()
  const mcpClients = useConnectedClientsPolling('authenticated')

  const [view, setView] = useState<View>('expanded')
  const [dismissed, setDismissed] = useState(false)
  const [openKey, setOpenKey] = useState<string | null>(null)

  const mcpReady = (mcpClients?.length ?? 0) > 0
  const socialReady = socialAccounts.length > 0
  const postReady = useMemo(
    () => scheduledPosts.some((p) => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  // Restore persisted view/dismissal once we know the workspace.
  useEffect(() => {
    if (!workspaceId) return
    const persisted = readView(workspaceId)
    setView(persisted.view)
    setDismissed(persisted.dismissed)
  }, [workspaceId])

  const steps = useMemo(
    () => [
      {
        key: 'ai',
        title: 'Connect your AI',
        desc: 'Plug Antwork into Claude, Cursor, or any MCP-aware tool. Then you can draft, schedule, and publish just by asking.',
        cta: 'Connect AI',
        href: `/workspace/${workspaceId}/connections`,
        done: mcpReady,
      },
      {
        key: 'social',
        title: 'Connect a social account',
        desc: 'Link at least one account so your AI has somewhere to publish what it drafts.',
        cta: 'Connect a social',
        href: `/workspace/${workspaceId}/connections`,
        done: socialReady,
      },
      {
        key: 'post',
        title: 'Publish your first post',
        desc: 'Ask your AI to draft a post, or write one in the composer — then schedule or publish it.',
        cta: 'Start posting',
        href: `/workspace/${workspaceId}/compose`,
        done: postReady,
      },
    ],
    [mcpReady, socialReady, postReady, workspaceId]
  )

  const doneCount = steps.filter((s) => s.done).length
  const allDone = doneCount === steps.length
  const firstIncomplete = steps.find((s) => !s.done)?.key ?? null

  // Default the open accordion section to the first incomplete step.
  const loaded = mcpClients !== null && !socialsLoading && !!currentWorkspace
  useEffect(() => {
    if (loaded && openKey === null) setOpenKey(firstIncomplete)
  }, [loaded, firstIncomplete, openKey])

  const persist = (next: { view?: View; dismissed?: boolean }) => {
    const merged = { view, dismissed, ...next }
    setView(merged.view)
    setDismissed(merged.dismissed)
    writeView(workspaceId, merged)
  }

  // Hold until both polls resolve so we don't flash the card or a wrong count.
  if (!loaded || dismissed) return null

  const pct = Math.round((doneCount / steps.length) * 100)

  // Closed → small launcher pill so the guide stays reachable.
  if (view === 'closed') {
    return (
      <button
        onClick={() => persist({ view: 'expanded' })}
        className="fixed bottom-5 right-5 z-50 flex items-center gap-2 h-10 pl-3 pr-3.5 bg-[#FDFCF9] border border-[#E5E2DC] shadow-[0_12px_32px_-8px_rgba(26,26,26,0.22)] font-sans text-[13px] font-semibold text-[#1A1A1A] hover:border-[#FF6D1F] transition-colors"
      >
        <ListChecks size={15} className="text-[#FF6D1F]" />
        Finish setup
        {!allDone && (
          <span className="font-sans text-[11px] font-semibold text-[#FF6D1F] bg-[#FF6D1F]/10 px-1.5 py-0.5">
            {doneCount}/{steps.length}
          </span>
        )}
      </button>
    )
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[360px] max-w-[calc(100vw-2.5rem)] bg-[#FDFCF9] border border-[#E5E2DC] shadow-[0_18px_50px_-12px_rgba(26,26,26,0.28)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-2 px-4 pt-3.5 pb-3">
        <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] flex-1">
          Finish setting up
        </span>
        <button
          onClick={() => persist({ view: view === 'minimized' ? 'expanded' : 'minimized' })}
          aria-label="Minimize"
          className="w-7 h-7 flex items-center justify-center text-[#999999] hover:text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
        >
          {view === 'minimized' ? <ChevronsUpDown size={15} /> : <ChevronsDownUp size={15} />}
        </button>
        <button
          onClick={() => persist({ view: 'closed' })}
          aria-label="Close"
          className="w-7 h-7 flex items-center justify-center text-[#999999] hover:text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
        >
          <X size={15} />
        </button>
      </div>

      {/* Progress bar */}
      <div className="px-4 pb-3">
        <div className="h-1.5 bg-[#F0ECE3] overflow-hidden">
          <div
            className="h-full bg-[#FF6D1F] transition-[width] duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {view === 'minimized' ? null : allDone ? (
        <div className="px-4 pb-4 pt-1">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-full bg-[#16A34A]/12 flex items-center justify-center shrink-0">
              <Sparkles size={16} className="text-[#16A34A]" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="font-sans text-[13px] font-semibold text-[#1A1A1A]">
                You&apos;re all set
              </p>
              <p className="font-sans text-[12px] text-[#777777] mt-0.5 leading-[1.5]">
                AI connected, social linked, first post out the door. Ask your AI for the next one.
              </p>
            </div>
          </div>
          <button
            onClick={() => persist({ dismissed: true })}
            className="mt-3 w-full h-9 bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 text-[#FDFCF9] font-sans text-[12px] font-semibold transition-colors"
          >
            Dismiss
          </button>
        </div>
      ) : (
        <div className="border-t border-[#E5E2DC]">
          {steps.map((step) => {
            const open = openKey === step.key
            return (
              <div key={step.key} className="border-b border-[#E5E2DC] last:border-b-0">
                <button
                  onClick={() => setOpenKey(open ? null : step.key)}
                  className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-[#FAF7F1] transition-colors"
                >
                  <StepDot done={step.done} active={open} />
                  <span
                    className={cn(
                      'flex-1 font-sans text-[13px] font-medium',
                      step.done ? 'text-[#999999] line-through' : 'text-[#1A1A1A]'
                    )}
                  >
                    {step.title}
                  </span>
                  <ChevronDown
                    size={15}
                    className={cn(
                      'text-[#999999] transition-transform shrink-0',
                      open && 'rotate-180'
                    )}
                  />
                </button>
                {open && !step.done && (
                  <div className="px-4 pb-4 pl-[44px] flex flex-col gap-3">
                    <p className="font-sans text-[12px] text-[#777777] leading-[1.55]">
                      {step.desc}
                    </p>
                    <Link
                      href={step.href}
                      className="inline-flex items-center gap-1.5 h-8 px-3.5 self-start bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 text-[#FDFCF9] font-sans text-[12px] font-semibold transition-colors"
                    >
                      {step.cta}
                      <ArrowRight size={13} />
                    </Link>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function StepDot({ done, active }: { done: boolean; active: boolean }) {
  if (done) {
    return (
      <span className="w-[18px] h-[18px] rounded-full bg-[#16A34A] flex items-center justify-center shrink-0">
        <Check size={11} className="text-[#FDFCF9]" strokeWidth={3} />
      </span>
    )
  }
  return (
    <span
      className={cn(
        'w-[18px] h-[18px] rounded-full border-2 shrink-0',
        active ? 'border-[#FF6D1F]' : 'border-[#D8D3C8]'
      )}
    />
  )
}
