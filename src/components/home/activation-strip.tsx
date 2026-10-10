'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, Circle, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { useWorkspace } from '@/contexts/workspace-context'
import { activation } from '@/lib/analytics'
import {
  ACTIVATION_STEPS,
  activationProgress,
  type ActivationProgress,
  type ActivationStep,
} from '@/lib/activation-checklist'
import { cn } from '@/lib/utils'
import { homeCard, homeCardHead, homeCardTitle } from '@/components/home/card'

/**
 * How far through activation this workspace is, as one row across the top of
 * Home until all five steps are done or the user hides it.
 *
 * It lived on Connections as a side card until 2026-10-09. Home is the page
 * about how the workspace is doing, so "what is still missing" belongs there;
 * Connections keeps only its header badge and per-step pills.
 * Earlier attempts are why it stays this small: `SetupChecklist` floated over
 * every page (removed in b5e69730) and #1330's step-by-step flow took over
 * Connections itself (reverted in #1333).
 */

const DISMISS_KEY = (uid: string) => `antwork:activation-checklist-dismissed:${uid}`

/** Where each open step is resolved. Connections owns both connect flows. */
const STEP_HREF: Partial<Record<ActivationStep, string>> = {
  ai: 'connections',
  // The same `?addAccount=1` the sidebar widget uses: scrolls to the picker
  // and focuses it once the page has loaded.
  account: 'connections?addAccount=1',
  draft: 'compose',
  ship: 'posts',
}

/**
 * Progress plus whether the strip should show.
 *
 * Null progress while posts are still loading: a strip that flashes "draft
 * your first post" for the half second before the posts arrive tells someone
 * with forty posts something false.
 */
function useActivationChecklist(accountCount: number) {
  const { user, userProfile } = useAuth()
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
  const uid = user?.uid

  // Per-viewer convenience, so browser storage rather than the user doc. A
  // cleared storage brings the strip back, which costs a click and loses nothing.
  const [dismissed, setDismissed] = useState(true)
  useEffect(() => {
    if (!uid) return
    try {
      setDismissed(window.localStorage.getItem(DISMISS_KEY(uid)) === '1')
    } catch {
      // error-reporting: log-only — storage is blocked, so nothing was ever
      // dismissed here. Showing the strip is the correct answer.
      setDismissed(false)
    }
  }, [uid])

  // "I won't be using an AI" settles the step as surely as connecting one.
  // The poller is shared and refcounted with Connections' InstallPanel, and is
  // off once the strip is hidden or the user has opted out: nothing here would
  // read the answer.
  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)
  const connectedClients = useConnectedClientsPolling('authenticated', !aiOptedOut && !dismissed)
  const aiSettled = aiOptedOut || (connectedClients?.length ?? 0) > 0

  const postsKnown = Boolean(currentWorkspace) && !loading && !postsLoading
  const progress = useMemo(
    () => (postsKnown ? activationProgress({ aiSettled, accountCount, posts: scheduledPosts }) : null),
    [postsKnown, aiSettled, accountCount, scheduledPosts],
  )

  const dismiss = useCallback(() => {
    setDismissed(true)
    if (progress) activation.activationChecklistDismissed(progress.doneCount)
    if (!uid) return
    try {
      window.localStorage.setItem(DISMISS_KEY(uid), '1')
    } catch {
      // error-reporting: log-only — storage is blocked. The strip hides for
      // this visit and comes back on the next, which is the right failure.
    }
  }, [progress, uid])

  const visible = progress !== null && progress.next !== null && !dismissed
  return { progress, visible, dismiss, aiOptedOut }
}

export function ActivationStrip({ accountCount }: { accountCount: number }) {
  const t = useTranslations('connections.activation')
  const { currentWorkspace } = useWorkspace()
  const { progress, visible, dismiss, aiOptedOut } = useActivationChecklist(accountCount)
  if (!visible || !progress) return null

  return (
    <section
      aria-labelledby="activation-title"
      className={homeCard}
    >
      <div className={cn(homeCardHead, 'pr-[6px]')}>
        <h2
          id="activation-title"
          className={homeCardTitle}
        >
          {t('label')}
        </h2>
        <span className="flex items-center gap-1">
          <span className="font-mono text-[11px] font-semibold tabular-nums text-ink">
            {t('progress', { done: progress.doneCount, total: ACTIVATION_STEPS.length })}
          </span>
          <button
            type="button"
            onClick={dismiss}
            aria-label={t('dismiss')}
            title={t('dismiss')}
            className="flex h-6 w-6 items-center justify-center rounded-[3px] text-[#8C857D] hover:text-ink hover:bg-paper transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      {/* Phone: progress as five segments, then only the step to do next.
          Five stacked rows of mostly struck-through steps pushed everything
          that needs the user below the fold. */}
      <div className="sm:hidden flex flex-col">
        <div className="flex gap-1 px-[18px] pt-3.5 pb-1" aria-hidden>
          {ACTIVATION_STEPS.map((step) => (
            <span key={step} className={cn('h-[5px] flex-1 rounded-full', progress.done[step] ? 'bg-flame' : 'bg-rule')} />
          ))}
        </div>
        {progress.next && (
          <ol>
            <StepCell
              step={progress.next}
              progress={progress}
              doneLabel={t('done')}
              workspaceId={currentWorkspace?.id}
            />
          </ol>
        )}
      </div>

      <ol className="hidden sm:grid sm:grid-cols-5">
        {ACTIVATION_STEPS.map((step) => (
          <StepCell
            key={step}
            step={step}
            progress={progress}
            doneLabel={step === 'ai' && aiOptedOut ? t('notUsingAi') : t('done')}
            workspaceId={currentWorkspace?.id}
          />
        ))}
      </ol>
    </section>
  )
}

function StepCell({
  step,
  progress,
  doneLabel,
  workspaceId,
}: {
  step: ActivationStep
  progress: ActivationProgress
  doneLabel: string
  workspaceId: string | undefined
}) {
  const t = useTranslations('connections.activation')
  const done = progress.done[step]
  const isNext = progress.next === step
  const Icon = done ? Check : Circle

  let action: ReactNode
  if (done) {
    action = <span className="font-mono text-[11px] font-semibold text-flame">{doneLabel}</span>
  } else if (step === 'results') {
    // Metrics land on the next refresh after publishing, so before then the
    // honest answer is a wait, not a link to an empty Analytics page.
    action = (
      <span className="font-mono text-[11px] font-semibold text-ink-muted">
        {progress.done.ship ? t('waitingForMetrics') : t('afterPublish')}
      </span>
    )
  } else if (workspaceId && STEP_HREF[step]) {
    action = (
      <Link
        href={`/workspace/${workspaceId}/${STEP_HREF[step]}` as never}
        onClick={() => activation.activationChecklistOpened(step, progress.doneCount)}
        className={cn(
          'inline-flex items-center gap-1 font-mono text-[11px] font-semibold transition-colors',
          isNext ? 'text-flame hover:text-ink' : 'text-ink-muted hover:text-ink',
        )}
      >
        {t(`actions.${step}`)}
        <ArrowRight className="h-3 w-3" />
      </Link>
    )
  }

  return (
    <li
      className={cn(
        'flex flex-col gap-2 px-[18px] py-[13px] border-rule',
        'border-t first:border-t-0 sm:border-t-0 sm:border-l sm:first:border-l-0',
        isNext && 'bg-flame-tint',
      )}
    >
      <span className="flex items-start gap-[9px]">
        <Icon
          className={cn(
            'mt-[2px] w-3.5 h-3.5 shrink-0',
            done ? 'text-flame' : isNext ? 'text-ink' : 'text-[#C9C3B8]',
          )}
          strokeWidth={done ? 2.5 : 2}
          aria-hidden
        />
        <span
          className={cn(
            'font-sans text-[13px] font-semibold leading-[1.35]',
            done ? 'text-ink-muted line-through decoration-[#C9C3B8]' : 'text-ink',
          )}
        >
          {t(`steps.${step}`)}
        </span>
        <span className="sr-only">{done ? t('done') : t('notDone')}</span>
      </span>
      <span className="pl-[23px]">{action}</span>
    </li>
  )
}
