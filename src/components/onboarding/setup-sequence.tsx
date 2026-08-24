'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { InstallPanel } from '@/components/onboarding/install-panel'
import { SocialIconButton } from '@/components/socials/social-icon-button'
import { Button } from '@/components/ui/button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'

type StepKey = 'social' | 'ai' | 'post'

const STEP_ORDER: StepKey[] = ['social', 'ai', 'post']

const PLATFORMS = [
  'linkedin',
  'x',
  'instagram',
  'threads',
  'tiktok',
  'youtube',
  'facebook',
  'pinterest',
] as const

/**
 * The post-signup setup sequence: connect a social account, connect an AI,
 * write the first post. Every step is skippable by design — the hard connect-AI
 * gate that used to live here was removed in March, and the point of bringing
 * a sequence back is to give the three steps a place to be asked for, not to
 * block anyone who is not ready.
 *
 * Ordered social-first because a connected account is what everything else needs: an
 * account can reach a workspace and never connect anything, and
 * connecting is best done in the first session.
 *
 * The step you are on is explicit state, advanced only by a click. It used to
 * be derived — the first step that was neither done nor skipped — which meant
 * readiness silently drove navigation, and that was wrong twice over:
 *
 *   - connecting one social account ended the social step instantly, so there
 *     was no way to connect a second one.
 *   - for anyone who already had an AI client and a post, that single
 *     connection satisfied all three steps at once and the whole sequence
 *     closed itself on the spot.
 *
 * Readiness is still tracked, but only to decide what to show: a tick, a
 * Continue button, an account list. Moving on is the user's call.
 */
export function SetupSequence() {
  const t = useTranslations('onboardingSequence')
  const router = useRouter()
  const { user } = useAuth()
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const workspaceId = currentWorkspace?.id ?? ''

  // Realtime (onSnapshot), which is what lets a connection show up here while
  // the OAuth popup is still open — no postMessage plumbing needed.
  const { socialAccounts } = useSocialAccounts()
  const mcpClients = useConnectedClientsPolling('authenticated')

  const socialReady = socialAccounts.length > 0
  const aiReady = (mcpClients?.length ?? 0) > 0
  const postReady = useMemo(
    () => scheduledPosts.some((p) => p.workspaceId === workspaceId),
    [scheduledPosts, workspaceId]
  )

  const [stepIndex, setStepIndex] = useState(0)
  const [skipped, setSkipped] = useState<StepKey[]>([])
  const popupRef = useRef<Window | null>(null)
  const closingRef = useRef(false)
  const announcedRef = useRef<Set<StepKey>>(new Set())

  const ready: Record<StepKey, boolean> = { social: socialReady, ai: aiReady, post: postReady }
  const active: StepKey | null = STEP_ORDER[stepIndex] ?? null
  const doneKeys = STEP_ORDER.filter((k) => ready[k])

  /** Close out the sequence. Idempotent server-side, so double-fires are safe. */
  const finish = useCallback(
    async (outcome: 'completed' | 'skipped', skippedNow: StepKey[]) => {
      if (closingRef.current) return
      closingRef.current = true
      try {
        const token = await user?.getIdToken()
        await fetch('/api/user/onboarding', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ outcome, stepsDone: doneKeys, stepsSkipped: skippedNow }),
        })
      } catch {
        // error-reporting: log-only — the stamp is a convenience. If it fails the
        // user simply sees the sequence again, which is recoverable and better
        // than blocking them here.
      }
      router.replace(workspaceId ? `/workspace/${workspaceId}/dashboard` : '/home')
    },
    [user, doneKeys, router, workspaceId]
  )

  // Announce each step exactly once as it actually completes. This is the real
  // activation signal — it fires when the connection lands, not when the user
  // clicks past it — so navigation below deliberately does not emit 'done'.
  useEffect(() => {
    for (const k of STEP_ORDER) {
      if (ready[k] && !announcedRef.current.has(k)) {
        announcedRef.current.add(k)
        trackEvent(EVENTS.ONBOARDING_STEP, { step: k, outcome: 'done' })
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socialReady, aiReady, postReady])

  // The OAuth callbacks all redirect to the workspace dashboard and none of
  // them know about this page, so the popup ends up parked there. Once the new
  // account shows up on the snapshot the popup has done its job.
  useEffect(() => {
    if (socialAccounts.length > 0) popupRef.current?.close()
  }, [socialAccounts.length])

  // Don't leave an orphaned OAuth window behind.
  useEffect(() => () => popupRef.current?.close(), [])

  /** Leave the current step. Only ever called from a click. */
  const leave = (from: StepKey, skip: boolean) => {
    const skippedNow = skip ? [...skipped, from] : skipped
    if (skip) {
      trackEvent(EVENTS.ONBOARDING_STEP, { step: from, outcome: 'skipped' })
      setSkipped(skippedNow)
    }
    const next = stepIndex + 1
    if (next >= STEP_ORDER.length) {
      void finish(skippedNow.length === 0 ? 'completed' : 'skipped', skippedNow)
      return
    }
    setStepIndex(next)
  }

  const connectSocial = async (platform: (typeof PLATFORMS)[number]) => {
    if (!user?.uid || !workspaceId) {
      // Say something. This used to `return` on its own, so when the page
      // rendered before a workspace was selected every platform button was a
      // dead click with no error, no network request and nothing in the
      // console. The page now gates on a resolved workspace, but a silent
      // no-op is the wrong failure mode to leave lying around.
      toast.error(t('notReady'))
      return
    }
    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin)
    url.searchParams.set('workspaceId', workspaceId)
    url.searchParams.set('userId', user.uid)
    // Same flag the socials page sets: it makes the single-account callbacks
    // auto-connect instead of routing through the account picker.
    url.searchParams.set('onboarding', 'true')
    if (platform === 'threads') {
      url.searchParams.set('token', await user.getIdToken())
    }

    // Popup, so the sequence survives the round trip and the user can come
    // straight back for another account.
    const popup = window.open(url.toString(), 'antwork_oauth', 'width=600,height=760')
    if (!popup) {
      // Blocked. Fall back to navigating this tab. The user lands on the
      // dashboard afterwards; `onboardingCompletedAt` is still unset, so /home
      // will bring them back here next time.
      toast.message(t('popupBlocked'))
      window.location.assign(url.toString())
      return
    }
    popupRef.current = popup
  }

  const steps: Record<StepKey, { title: string; body: string; skip: string }> = {
    social: { title: t('social.title'), body: t('social.body'), skip: t('skip') },
    ai: { title: t('ai.title'), body: t('ai.body'), skip: t('skip') },
    post: { title: t('post.title'), body: t('post.body'), skip: t('skipAll') },
  }

  // finish() has been called and is redirecting; hold the frame rather than
  // flashing an empty sequence.
  if (!active) return <BrandedLoading />

  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A] flex flex-col items-center px-6 py-12">
      <div className="w-full max-w-[640px]">
        {/* Progress */}
        <div className="flex items-center gap-2 mb-8" aria-label={t('progress', { n: stepIndex + 1 })}>
          {STEP_ORDER.map((k, i) => (
            <div
              key={k}
              className={`h-1 flex-1 rounded-full ${
                ready[k] || i < stepIndex ? 'bg-[#FF6D1F]' : i === stepIndex ? 'bg-[#1A1A1A]' : 'bg-[#E5E2DC]'
              }`}
            />
          ))}
        </div>
        <p className="text-sm text-[#555555] mb-2">{t('progress', { n: stepIndex + 1 })}</p>
        <h1 className="text-[34px] font-semibold leading-tight tracking-[-0.02em] mb-3">
          {steps[active].title}
        </h1>
        <p className="text-[#555555] text-[17px] leading-relaxed mb-8">{steps[active].body}</p>

        {active === 'social' && (
          <div className="mb-8">
            <div className="grid grid-cols-4 gap-3">
              {PLATFORMS.map((p) => (
                <SocialIconButton key={p} platform={p} onConnect={() => connectSocial(p)} />
              ))}
            </div>
            {socialReady && (
              <div className="mt-5">
                <p className="text-[15px] font-medium mb-1">
                  {t('social.connected', { n: socialAccounts.length })}
                </p>
                <p className="text-[15px] text-[#555555]">
                  {socialAccounts.map((a) => a.accountName).join(', ')}
                </p>
                <p className="text-[15px] text-[#555555] mt-2">{t('social.moreHint')}</p>
              </div>
            )}
          </div>
        )}

        {active === 'ai' && (
          <div className="mb-8">
            <InstallPanel mode="authenticated" />
          </div>
        )}

        {active === 'post' && (
          <Button
            className="mb-8 bg-[#1A1A1A] text-[#FAF7F1] hover:bg-[#333]"
            onClick={() => {
              void finish('completed', skipped)
              router.push(`/workspace/${workspaceId}/compose` as never)
            }}
          >
            {t('post.cta')}
          </Button>
        )}

        <div className="flex items-center gap-4">
          {active !== 'post' && ready[active] && (
            <Button
              className="bg-[#1A1A1A] text-[#FAF7F1] hover:bg-[#333]"
              onClick={() => leave(active, false)}
            >
              {t('continue')}
            </Button>
          )}
          <button
            type="button"
            onClick={() => leave(active, true)}
            className="text-[15px] text-[#555555] underline underline-offset-4 hover:text-[#1A1A1A]"
          >
            {steps[active].skip}
          </button>
        </div>
      </div>
    </div>
  )
}
