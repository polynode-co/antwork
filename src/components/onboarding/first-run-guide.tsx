'use client'

import { useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Bot, Check, Copy, Share2, Sparkles, type LucideIcon } from 'lucide-react'

import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { Anty } from '@/components/brand/anty'
import { AppEmptyState } from '@/components/ui/app-surface'
import { RaisedButton } from '@/components/ui/raised-button'
import { cn } from '@/lib/utils'

/**
 * What a brand-new workspace says on every page, instead of nothing.
 *
 * A new user can open Posts, Compose, Media, Analytics and Calendar in turn
 * and find each one empty, without learning that the product is driven from
 * their AI assistant, when the only place that says so is the Connections
 * page they have already left. An empty page is the moment someone is asking "what now", so
 * each of them answers it here, with the ONE step still missing.
 *
 * Gone for good once the workspace holds a single post. Past that point an
 * empty filter is just an empty filter, and the pages keep their own states.
 */

export type FirstRunSurface = 'posts' | 'calendar' | 'analytics' | 'media' | 'compose'

/** What is still missing, in the order a new user has to do it. */
export type FirstRunStep = 'ai' | 'accounts' | 'prompt' | 'write'

/**
 * The next step, or null when there is nothing to say (or nothing known yet).
 *
 * Null while anything is still loading: a guide that flashes "connect an
 * account" for the half second before the accounts arrive tells a set-up user
 * something false.
 */
export function useFirstRunStep(): FirstRunStep | null {
  const { userProfile } = useAuth()
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()

  const postsKnown = Boolean(currentWorkspace) && !loading && !postsLoading
  const hasPosts = scheduledPosts.length > 0
  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)

  // Only listen while the guide could still show. The poller is shared and
  // refcounted, so this costs nothing on Connections, which already runs it,
  // and nothing at all once the workspace has a post.
  const clients = useConnectedClientsPolling('authenticated', postsKnown && !hasPosts && !aiOptedOut)

  if (!postsKnown || hasPosts || accountsLoading) return null
  if (!aiOptedOut) {
    if (clients === null) return null
    if (clients.length === 0) return 'ai'
  }
  if (socialAccounts.length === 0) return 'accounts'
  return aiOptedOut ? 'write' : 'prompt'
}

const STEP_ICON: Record<FirstRunStep, LucideIcon> = {
  ai: Bot,
  accounts: Share2,
  prompt: Sparkles,
  write: Sparkles,
}

/**
 * The prompt to paste, with a copy button.
 *
 * The same sentence the consent page's "Connection live" screen hands out, read
 * from the same key, so the two can never suggest different first prompts.
 */
function StarterPrompt({ className }: { className?: string }) {
  const t = useTranslations('firstRun')
  const tConsent = useTranslations('oauthConsent')
  const [copied, setCopied] = useState(false)
  const prompt = tConsent('firstPromptExample')

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // error-reporting: log-only — the browser denied clipboard access. The
      // prompt stays on screen and selectable, so nothing is blocked.
    }
  }

  return (
    <div
      className={cn(
        'flex w-full max-w-md items-start gap-3 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper px-3.5 py-3 text-left',
        className
      )}
    >
      <p className="flex-1 font-mono text-[12.5px] leading-[19px] text-ink">&ldquo;{prompt}&rdquo;</p>
      <button
        type="button"
        onClick={copy}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-[3px] border-[1.5px] border-[#D8D3C9] bg-paper px-2.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted transition-colors hover:border-ink hover:text-ink"
      >
        {copied ? (
          <>
            <Check className="h-3 w-3 text-flame" strokeWidth={2.5} />
            {t('copied')}
          </>
        ) : (
          <>
            <Copy className="h-3 w-3" />
            {t('copy')}
          </>
        )}
      </button>
    </div>
  )
}

function useStepAction(step: FirstRunStep, surface: FirstRunSurface) {
  const t = useTranslations('firstRun')
  const router = useRouter()
  const params = useParams()
  const workspaceId = params.workspaceId as string

  if (step === 'ai') {
    return { label: t('actions.ai'), go: () => router.push(`/workspace/${workspaceId}/connections`) }
  }
  if (step === 'accounts') {
    return {
      label: t('actions.accounts'),
      go: () => router.push(`/workspace/${workspaceId}/connections#add-account`),
    }
  }
  // Writing by hand happens on Compose; pointing Compose at itself is a dead click.
  if (step === 'write' && surface !== 'compose') {
    return { label: t('actions.write'), go: () => router.push(`/workspace/${workspaceId}/compose`) }
  }
  return null
}

/**
 * The full-page version, for a page whose only content would be the empty state.
 */
export function FirstRunEmptyState({
  surface,
  step,
}: {
  surface: FirstRunSurface
  step: FirstRunStep
}) {
  const t = useTranslations('firstRun')
  const action = useStepAction(step, surface)

  return (
    <AppEmptyState
      icon={STEP_ICON[step]}
      art={<Anty pose="carrying" height={120} />}
      title={t(`surfaces.${surface}`)}
      description={t(`steps.${step}`)}
      action={
        step === 'prompt' ? (
          <StarterPrompt />
        ) : action ? (
          <RaisedButton
            variant="primary"
            onClick={action.go}
            className="px-5 py-2.5 font-sans text-[13px] font-semibold"
          >
            {action.label}
          </RaisedButton>
        ) : undefined
      }
    />
  )
}

/**
 * The strip version, for a page that still has chrome worth showing — an empty
 * calendar grid is still a calendar. Renders nothing once there is nothing left
 * to say, so a caller can mount it unconditionally.
 */
export function FirstRunBanner({ surface, className }: { surface: FirstRunSurface; className?: string }) {
  const step = useFirstRunStep()
  const t = useTranslations('firstRun')
  const action = useStepAction(step ?? 'prompt', surface)

  if (step === null) return null
  // On Compose, someone who writes by hand is already where they should be.
  if (surface === 'compose' && step === 'write') return null
  // Compose has its own "No accounts connected" block next to the editor with
  // the same button; the strip above it made two of them on one screen.
  if (surface === 'compose' && step === 'accounts') return null

  const Icon = STEP_ICON[step]

  return (
    <div
      role="status"
      className={cn(
        'flex flex-col gap-3 border-b border-[#D8D3C9] bg-band px-4 py-2.5 md:py-3.5 sm:px-8 md:flex-row md:items-center md:justify-between',
        className
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-flame" aria-hidden />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-sans text-[13px] font-semibold text-ink">
            {t(`surfaces.${surface}`)}
            {/* Phone: one line, the action as a link. The full explanation and
                a raised button took a third of the screen above the editor. */}
            {step !== 'prompt' && action && (
              <button
                type="button"
                onClick={action.go}
                className="md:hidden ml-1.5 font-semibold text-flame underline underline-offset-2"
              >
                {action.label}
              </button>
            )}
          </p>
          <p className={cn('font-sans text-[12.5px] leading-[1.5] text-ink-muted', step !== 'prompt' && action && 'hidden md:block')}>
            {t(`steps.${step}`)}
          </p>
        </div>
      </div>
      {step === 'prompt' ? (
        <StarterPrompt className="md:max-w-sm" />
      ) : action ? (
        <RaisedButton
          variant="primary"
          onClick={action.go}
          className="hidden md:inline-flex shrink-0 self-start px-4 py-2 font-sans text-[13px] font-semibold md:self-auto"
        >
          {action.label}
        </RaisedButton>
      ) : null}
    </div>
  )
}
