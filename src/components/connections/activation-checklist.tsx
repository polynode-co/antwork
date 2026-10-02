'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { ArrowRight, Check, Circle, X } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { activation } from '@/lib/analytics'
import {
  ACTIVATION_STEPS,
  activationProgress,
  type ActivationProgress,
  type ActivationStep,
} from '@/lib/activation-checklist'
import { cn } from '@/lib/utils'

/**
 * How far through activation this workspace is, and what is still missing.
 *
 * It sits where `SetupStatus` sits on Connections and replaces it until all
 * five steps are done or the user hides it. Two earlier attempts are why it
 * looks like this rather than something bigger: `SetupChecklist` floated over
 * every page, covering the very page it pointed at (removed in b5e69730), and
 * #1330's step-by-step flow took over Connections itself (reverted in #1333).
 * This is one card on the page people already land on, and it can be closed.
 */

const DISMISS_KEY = (uid: string) => `antwork:activation-checklist-dismissed:${uid}`

/** Steps whose action lives further down this same page, by element id. */
const ON_PAGE_TARGET: Partial<Record<ActivationStep, string>> = {
  ai: 'connect-ai',
  account: 'add-account',
}

const PAGE_FOR_STEP: Partial<Record<ActivationStep, 'compose' | 'posts'>> = {
  draft: 'compose',
  ship: 'posts',
}

/**
 * Progress plus whether the card should show.
 *
 * Null progress while posts are still loading: a card that flashes "draft
 * your first post" for the half second before the posts arrive tells someone
 * with forty posts something false.
 */
export function useActivationChecklist({
  aiSettled,
  accountCount,
}: {
  aiSettled: boolean
  accountCount: number
}) {
  const { user } = useAuth()
  const { currentWorkspace, scheduledPosts, loading, postsLoading } = useWorkspace()
  const uid = user?.uid

  // Per-viewer convenience, so browser storage rather than the user doc. A
  // cleared storage brings the card back, which costs a click and loses nothing.
  const [dismissed, setDismissed] = useState(true)
  useEffect(() => {
    if (!uid) return
    try {
      setDismissed(window.localStorage.getItem(DISMISS_KEY(uid)) === '1')
    } catch {
      // error-reporting: log-only — storage is blocked, so nothing was ever
      // dismissed here. Showing the card is the correct answer.
      setDismissed(false)
    }
  }, [uid])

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
      // error-reporting: log-only — storage is blocked. The card hides for
      // this visit and comes back on the next, which is the right failure.
    }
  }, [progress, uid])

  const visible = progress !== null && progress.next !== null && !dismissed
  return { progress, visible, dismiss }
}

export function ActivationChecklist({
  progress,
  aiOptedOut,
  onDismiss,
}: {
  progress: ActivationProgress
  aiOptedOut: boolean
  onDismiss: () => void
}) {
  const t = useTranslations('connections.activation')
  const { currentWorkspace } = useWorkspace()
  const workspaceId = currentWorkspace?.id

  return (
    <div className="w-full lg:w-[360px] shrink-0 flex flex-col bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
      <div className="flex items-center justify-between gap-3 pl-[14px] pr-[6px] py-[5px] bg-band border-b-[1.5px] border-ink">
        <span className="font-mono text-[10px] font-semibold tracking-[0.13em] uppercase text-[#8C857D]">
          {t('label')}
        </span>
        <span className="flex items-center gap-1">
          <span className="font-mono text-[11px] font-semibold tabular-nums text-ink">
            {t('progress', { done: progress.doneCount, total: ACTIVATION_STEPS.length })}
          </span>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('dismiss')}
            title={t('dismiss')}
            className="flex h-6 w-6 items-center justify-center rounded-[3px] text-[#8C857D] hover:text-ink hover:bg-paper transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>

      {ACTIVATION_STEPS.map((step, i) => (
        <StepRow
          key={step}
          step={step}
          done={progress.done[step]}
          isNext={progress.next === step}
          label={t(`steps.${step}`)}
          doneLabel={step === 'ai' && aiOptedOut ? t('notUsingAi') : t('done')}
          workspaceId={workspaceId}
          stepsDone={progress.doneCount}
          blocked={step === 'results' && !progress.done.ship}
          last={i === ACTIVATION_STEPS.length - 1}
        />
      ))}
    </div>
  )
}

function StepRow({
  step,
  done,
  isNext,
  label,
  doneLabel,
  workspaceId,
  stepsDone,
  blocked,
  last,
}: {
  step: ActivationStep
  done: boolean
  isNext: boolean
  label: string
  doneLabel: string
  workspaceId: string | undefined
  stepsDone: number
  /** Results cannot arrive before something has gone out; there is nothing to click. */
  blocked: boolean
  last: boolean
}) {
  const t = useTranslations('connections.activation')
  const Icon = done ? Check : Circle

  const actionClass = cn(
    'inline-flex items-center gap-1 shrink-0 font-mono text-[11px] font-semibold transition-colors',
    isNext ? 'text-flame hover:text-ink' : 'text-ink-muted hover:text-ink',
  )
  const track = () => activation.activationChecklistOpened(step, stepsDone)

  let right: ReactNode
  if (done) {
    right = <span className="font-mono text-[11px] font-semibold shrink-0 text-flame">{doneLabel}</span>
  } else if (step === 'results') {
    // Metrics land on the next refresh after publishing, so before then the
    // honest answer is a wait, not a link to an empty Analytics page.
    right = (
      <span className="font-mono text-[11px] font-semibold shrink-0 text-ink-muted">
        {blocked ? t('afterPublish') : t('waitingForMetrics')}
      </span>
    )
  } else if (ON_PAGE_TARGET[step]) {
    const target = ON_PAGE_TARGET[step]
    right = (
      <button
        type="button"
        className={actionClass}
        onClick={() => {
          track()
          document.getElementById(target!)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }}
      >
        {t(`actions.${step}`)}
        <ArrowRight className="h-3 w-3" />
      </button>
    )
  } else if (workspaceId && PAGE_FOR_STEP[step]) {
    right = (
      <Link href={`/workspace/${workspaceId}/${PAGE_FOR_STEP[step]}`} className={actionClass} onClick={track}>
        {t(`actions.${step}`)}
        <ArrowRight className="h-3 w-3" />
      </Link>
    )
  }

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 px-[14px] py-[11px]',
        !last && 'border-b border-rule',
      )}
    >
      <span className="flex items-center gap-[9px] min-w-0">
        <Icon
          className={cn('w-3.5 h-3.5 shrink-0', done ? 'text-flame' : isNext ? 'text-ink' : 'text-[#C9C3B8]')}
          strokeWidth={done ? 2.5 : 2}
          aria-hidden
        />
        <span
          className={cn(
            'font-sans text-[13px] font-semibold truncate',
            done ? 'text-ink-muted line-through decoration-[#C9C3B8]' : 'text-ink',
          )}
        >
          {label}
        </span>
        <span className="sr-only">{done ? t('done') : t('notDone')}</span>
      </span>
      {right}
    </div>
  )
}
