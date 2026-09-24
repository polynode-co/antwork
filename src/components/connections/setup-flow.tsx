'use client'

import React, { useEffect, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import { collection, getDocs, limit, query, where } from 'firebase/firestore'
import { ArrowUpRight, Check, Copy, Loader, PenLine } from 'lucide-react'

import { db } from '@/lib/firebase'
import { useAuth } from '@/components/auth/auth-context'
import { StepCard, StepPill } from '@/components/connections/step-card'
import type { ConnectedClient } from '@/components/onboarding/install-panel'
import { RaisedButton, raisedClass } from '@/components/ui/raised-button'
import { Link } from '@/i18n/routing'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { matchMcpClient } from '@/lib/mcp-install'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import { cn } from '@/lib/utils'
import type { SocialAccount } from '@/types/database'

/**
 * The first-run version of Connections: one step at a time, ending in a post.
 *
 * The two-card page asked a new account to wire up an AI and a social account
 * side by side and stopped there, so a new account could connect both and
 * still never draft
 * anything — setup that ends at "connected" leaves the user one unexplained
 * step short of the thing they signed up for. So this sequence does not end at
 * a connection. Its last step is the first draft, opened in the user's own AI
 * with the prompt already typed, and it only closes once a post exists.
 *
 * Order: account, then AI, then the draft. The account comes first because it
 * happens inside the app in one OAuth round trip, and because the draft step
 * needs a platform to name in its prompt. Anyone who arrives through an AI
 * connector already has step two done and skips straight past it.
 *
 * The current step is DERIVED, never stored. Both connects leave the app — a
 * provider consent screen, or the user's AI client — and come back as a full
 * page load, which is exactly how the account picker kept vanishing (#1323).
 * Reading the step off what is actually connected means a return always lands
 * on the right one, on any device.
 */

export type SetupStepKey = 'accounts' | 'ai' | 'post'

const STEPS: SetupStepKey[] = ['accounts', 'ai', 'post']

/** Poll cadence for the draft step. One read per tick (see `useHasPost`). */
const POST_POLL_MS = 5_000

/**
 * Whether the workspace holds a post yet.
 *
 * Its own `limit`ed query rather than the workspace context's post list, for
 * two reasons. The context orders by `scheduledFor`, and Firestore drops every
 * document without that field from an ordered query, so a bare draft could be
 * invisible to it. And the context loads the whole collection, which is a lot
 * of reads to repeat every few seconds just to learn "any at all?".
 *
 * Polls only while `enabled` and the tab is visible: a draft is made in another
 * app, so this is the one place the page cannot be told about it.
 */
function useHasPost(workspaceId: string, enabled: boolean): boolean | null {
  const [hasPost, setHasPost] = useState<boolean | null>(null)

  useEffect(() => {
    if (!workspaceId || !enabled) return
    let cancelled = false

    const check = async () => {
      if (document.visibilityState !== 'visible') return
      try {
        const snap = await getDocs(
          query(collection(db, 'posts'), where('workspaceId', '==', workspaceId), limit(5))
        )
        if (!cancelled) setHasPost(snap.docs.some((d) => !d.data().deletedAt))
      } catch {
        // error-reporting: log-only — a failed tick is retried on the next one,
        // and the step simply keeps waiting in the meantime.
      }
    }

    void check()
    const timer = window.setInterval(check, POST_POLL_MS)
    const onVisible = () => void check()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [workspaceId, enabled])

  return hasPost
}

/**
 * Where the first prompt can be opened already typed, by client.
 *
 * Both are the hosts' own `?q=` entry points. Every other client (Claude Code,
 * Cursor, the CLIs) has no web URL to open, so they get the copy button.
 */
function promptDeeplink(clientId: string | undefined, prompt: string): string | null {
  const q = encodeURIComponent(prompt)
  if (clientId === 'claude-desktop') return `https://claude.ai/new?q=${q}`
  if (clientId === 'chatgpt') return `https://chatgpt.com/?q=${q}`
  return null
}

export function SetupFlow({
  workspaceId,
  socialAccounts,
  connectedClients,
  aiConnected,
  aiOptedOut,
  accountsStep,
  aiStep,
  accountsStatus,
  accountsFooter,
}: {
  workspaceId: string
  socialAccounts: SocialAccount[]
  connectedClients: ConnectedClient[] | null
  aiConnected: boolean
  aiOptedOut: boolean
  /** `SocialsTab`. Kept mounted on every step — see below. */
  accountsStep: React.ReactNode
  /** `InstallPanel`. */
  aiStep: React.ReactNode
  accountsStatus?: React.ReactNode
  accountsFooter?: React.ReactNode
}) {
  const t = useTranslations('connections.flow')
  const { user } = useAuth()

  const hasSocial = socialAccounts.length > 0
  const aiSettled = aiConnected || aiOptedOut
  const derived: SetupStepKey = !hasSocial ? 'accounts' : !aiSettled ? 'ai' : 'post'

  // A finished step can be reopened from the rail ("add another account").
  // Cleared whenever the derived step moves, so progress always pulls the user
  // forward rather than leaving them on a step they had only glanced back at.
  // Remembered alongside the step it was opened from, so it lapses by itself
  // the moment `derived` moves on.
  const [viewing, setViewingState] = useState<{ key: SetupStepKey; from: SetupStepKey } | null>(null)
  const setViewing = (key: SetupStepKey | null) =>
    setViewingState(key === null ? null : { key, from: derived })
  const active = viewing && viewing.from === derived ? viewing.key : derived

  const hasPost = useHasPost(workspaceId, derived === 'post')

  // Per-step events, fired on the transition seen in THIS session only. A
  // reload that finds a step already done says nothing, so each step is
  // counted once, when it happened, rather than once per page view.
  const previous = useRef<{ social: boolean; ai: boolean } | null>(null)
  useEffect(() => {
    const now = { social: hasSocial, ai: aiSettled }
    const before = previous.current
    previous.current = now
    if (!before) return
    if (!before.social && now.social) {
      trackEvent(EVENTS.ONBOARDING_STEP, { step: 'accounts', outcome: 'done' })
    }
    if (!before.ai && now.ai) {
      trackEvent(EVENTS.ONBOARDING_STEP, {
        step: 'ai',
        outcome: aiConnected ? 'done' : 'skipped',
      })
    }
  }, [hasSocial, aiSettled, aiConnected])

  // Close the sequence once a post exists: the durable stamp and the
  // server-side `onboarding_finished`. Deliberately NOT followed by a profile
  // refresh — that would swap this view for the regular page mid-celebration.
  // The next visit reads the stamp and opens the regular page.
  // Only on the last step: a workspace with old posts but no account left
  // connected still has step one to do.
  const finished = derived === 'post' && hasPost === true
  const stampedRef = useRef(false)
  useEffect(() => {
    if (!finished || stampedRef.current || !user) return
    stampedRef.current = true
    trackEvent(EVENTS.ONBOARDING_STEP, { step: 'post', outcome: 'done' })
    void postOnboarding(user, {
      outcome: 'completed',
      stepsDone: ['accounts', ...(aiConnected ? ['ai'] : []), 'post'],
      stepsSkipped: aiConnected ? [] : ['ai'],
    })
  }, [finished, user, aiConnected])

  const stepIndex = STEPS.indexOf(derived)
  const done = (key: SetupStepKey) =>
    key === 'accounts' ? hasSocial : key === 'ai' ? aiSettled : finished

  return (
    <div className="mx-auto w-full max-w-[860px] px-4 sm:px-6 md:px-8 py-6 pb-10 flex flex-col gap-5">
      <p className="font-sans text-[14px] leading-[22px] text-ink-soft max-w-[640px]">
        {t('intro')}
      </p>

      <ol className="grid grid-cols-3 gap-2" aria-label={t('railLabel')}>
        {STEPS.map((key, i) => {
          const isDone = done(key)
          const isActive = key === active
          // Only finished steps (and the current one) can be opened. A step
          // ahead of the user has nothing to act on yet.
          const reachable = isDone || i <= stepIndex
          return (
            <li key={key}>
              <button
                type="button"
                disabled={!reachable}
                onClick={() => setViewing(key === derived ? null : key)}
                aria-current={isActive ? 'step' : undefined}
                className={cn(
                  'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-[4px] border-[1.5px] text-left transition-colors',
                  isActive ? 'border-ink bg-paper' : 'border-[#D8D3C9] bg-band',
                  reachable ? 'hover:border-ink' : 'opacity-60 cursor-default'
                )}
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-bold',
                    isDone ? 'bg-flame text-white' : isActive ? 'bg-ink text-paper' : 'bg-paper text-ink-muted'
                  )}
                >
                  {isDone ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
                </span>
                <span className="min-w-0 font-sans text-[12.5px] sm:text-[13px] font-semibold text-ink truncate">
                  {t(`rail.${key}`)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>

      {/* Mounted on every step, hidden when not current. `SocialsTab` is what
          reads an OAuth return's `?success=` / `?error=`, toasts it, and clears
          the pending-connect marker — and a successful return moves the flow
          straight to step two, so a tab mounted only on step one would never
          see the success it was sent back with, and would later misreport the
          connect as abandoned. */}
      <div className={active === 'accounts' ? undefined : 'hidden'}>
        <StepCard
          step={1}
          title={t('accounts.title')}
          description={t('accounts.body')}
          status={accountsStatus}
          footer={accountsFooter}
        >
          {accountsStep}
          {hasSocial && active === 'accounts' && derived !== 'accounts' && (
            <div className="mt-5 flex justify-end">
              <RaisedButton
                variant="primary"
                onClick={() => setViewing(null)}
                className="px-4 py-2 font-sans text-[13px] font-semibold"
              >
                {t('continue')}
              </RaisedButton>
            </div>
          )}
        </StepCard>
      </div>

      {active === 'ai' && (
        <StepCard
          step={2}
          title={t('ai.title')}
          description={t('ai.body')}
          status={
            <StepPill
              icon={aiSettled ? Check : Loader}
              label={aiConnected ? t('ai.connected') : aiOptedOut ? t('ai.notUsing') : t('ai.listening')}
              tone={aiSettled ? 'done' : 'pending'}
              spin={!aiSettled}
            />
          }
        >
          {aiStep}
        </StepCard>
      )}

      {active === 'post' && (
        <FirstPostStep
          workspaceId={workspaceId}
          platform={socialAccounts[0]?.platform}
          client={connectedClients?.[0] ?? null}
          aiConnected={aiConnected}
          finished={finished}
        />
      )}

      <div className="flex justify-center">
        <SkipSetup
          stepsDone={[...(hasSocial ? ['accounts'] : []), ...(aiConnected ? ['ai'] : [])]}
          stepsSkipped={STEPS.filter((k) => (k === 'ai' ? !aiConnected : !done(k)))}
        />
      </div>
    </div>
  )
}

function FirstPostStep({
  workspaceId,
  platform,
  client,
  aiConnected,
  finished,
}: {
  workspaceId: string
  platform: string | undefined
  client: ConnectedClient | null
  aiConnected: boolean
  finished: boolean
}) {
  const t = useTranslations('connections.flow')
  const [copied, setCopied] = useState(false)

  const clientMeta = client ? matchMcpClient(client.clientName) : undefined
  const clientName = clientMeta?.name ?? client?.clientName ?? t('post.yourAi')
  const prompt = t('post.prompt', {
    platform: platform ? getPlatformDisplayName(platform) : t('post.socialFallback'),
  })
  const deeplink = aiConnected ? promptDeeplink(clientMeta?.id, prompt) : null

  const opened = (method: 'deeplink' | 'copy') =>
    trackEvent(EVENTS.FIRST_PROMPT_OPENED, { client_id: clientMeta?.id ?? 'unknown', method })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt)
      setCopied(true)
      opened('copy')
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // error-reporting: log-only — the browser denied clipboard access. The
      // prompt stays on screen and selectable, so nothing is blocked.
    }
  }

  if (finished) {
    return (
      <StepCard
        step={3}
        title={t('post.doneTitle')}
        description={t('post.doneBody')}
        status={<StepPill icon={Check} label={t('post.doneTag')} tone="done" />}
      >
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/workspace/${workspaceId}/posts`}
            className={raisedClass('primary', 'px-5 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold')}
          >
            {t('post.review')}
          </Link>
          <p className="font-sans text-[12.5px] text-ink-muted">{t('post.scheduleHint')}</p>
        </div>
      </StepCard>
    )
  }

  // No AI: the draft is written by hand, and Compose is where that happens.
  if (!aiConnected) {
    return (
      <StepCard
        step={3}
        title={t('post.manualTitle')}
        description={t('post.manualBody')}
        status={<StepPill icon={Loader} label={t('post.waiting')} spin />}
      >
        <Link
          href={`/workspace/${workspaceId}/compose`}
          className={raisedClass('primary', 'gap-2 px-5 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold')}
        >
          <PenLine className="h-3.5 w-3.5" />
          {t('post.compose')}
        </Link>
      </StepCard>
    )
  }

  return (
    <StepCard
      step={3}
      title={t('post.title', { client: clientName })}
      description={t('post.body')}
      status={<StepPill icon={Loader} label={t('post.waiting')} spin />}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band px-4 py-3.5">
          <p className="flex-1 font-mono text-[13px] leading-[20px] text-ink">&ldquo;{prompt}&rdquo;</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {deeplink && (
            <a
              href={deeplink}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => opened('deeplink')}
              className={raisedClass('primary', 'gap-2 px-5 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold')}
            >
              {t('post.open', { client: clientName })}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </a>
          )}
          <button
            type="button"
            onClick={copy}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-paper font-sans text-[13px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-flame" strokeWidth={2.5} /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? t('post.copied') : deeplink ? t('post.copyInstead') : t('post.copy', { client: clientName })}
          </button>
        </div>

        <p className="font-sans text-[12.5px] leading-[1.5] text-ink-muted">
          {t.rich('post.manualLink', {
            link: (chunks) => (
              <Link href={`/workspace/${workspaceId}/compose`} className="underline hover:text-ink">
                {chunks}
              </Link>
            ),
          })}
        </p>
      </div>
    </StepCard>
  )
}

/**
 * The way out. Always offered: a sequence with no exit makes the people who
 * would leave anyway leave sooner, and without saying which step lost them.
 * Skipping stamps the account like finishing does, so it never comes back, and
 * `steps_skipped` records where they were.
 */
function SkipSetup({ stepsDone, stepsSkipped }: { stepsDone: string[]; stepsSkipped: string[] }) {
  const t = useTranslations('connections.flow')
  const { user, refreshUserProfile } = useAuth()
  const [busy, setBusy] = useState(false)

  const skip = async () => {
    if (!user || busy) return
    setBusy(true)
    await postOnboarding(user, { outcome: 'skipped', stepsDone, stepsSkipped })
    await refreshUserProfile()
    setBusy(false)
  }

  return (
    <button
      type="button"
      onClick={skip}
      disabled={busy}
      className="font-sans text-[12.5px] text-ink-muted underline-offset-2 hover:text-ink hover:underline disabled:opacity-50"
    >
      {t('skip')}
    </button>
  )
}

async function postOnboarding(
  user: { getIdToken: () => Promise<string> },
  body: { outcome: 'completed' | 'skipped'; stepsDone: string[]; stepsSkipped: string[] }
) {
  try {
    const token = await user.getIdToken()
    await fetch('/api/user/onboarding', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    })
  } catch {
    // error-reporting: log-only — the stamp is idempotent and only decides
    // which view Connections opens with. If it fails the user sees setup again
    // next visit, where it re-stamps on its own once a post exists.
  }
}
