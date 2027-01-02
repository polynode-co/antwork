'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useParams, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { flatButtonClass } from '@/components/ui/flat-button'
import { blockedKind } from '@/lib/socials/account-attention'
import { OnboardingQuestionnaire } from '@/components/onboarding/onboarding-questionnaire'
import { WebOnboardingFlow } from '@/components/onboarding/web-onboarding-flow'
import { useWebOnboardingV2 } from '@/hooks/use-web-onboarding-v2'
import { useOnboardingDone } from '@/hooks/use-onboarding-done'
import { needsOnboardingQuestionnaire } from '@/lib/onboarding-questionnaire'
import { ClaudeSkillStrip } from '@/components/connections/claude-skill-strip'
import { SetupCompletePrompt } from '@/components/onboarding/setup-complete-prompt'
import {
  AccountPickerModal,
  isPickerPlatform,
  type PickerPlatform,
} from '@/components/connections/account-picker-modal'
import { AiClientsTable, aiClientRows, useAgo } from '@/components/connections/ai-clients-table'
import { activation } from '@/lib/analytics'
import {
  holdPendingPicker,
  isPickerSessionSpent,
  readPendingPicker,
  releasePendingPicker,
} from '@/lib/connections/pending-picker'
import { clearPendingConnect } from '@/lib/connections/pending-connect'
import {
  connectedPlatformFromSuccess,
  firstAccountPath,
  readFirstAccountSetup,
} from '@/lib/connections/first-account-setup'
import { clearMcpConnectOrigin, readMcpConnectOrigin } from '@/lib/socials/connect-origin'
import { LOST_PAGES_PARAM } from '@/lib/socials/facebook-callback-pages'
import { matchMcpClient } from '@/lib/mcp-install'
import { Link } from '@/i18n/routing'
import { ArrowUpRight, BookOpen, Plus } from 'lucide-react'
import { SlackMark } from '@/components/slack/slack-mark'
import { noteAccountConnected } from '@/components/billing/trial-ending-banner'

/**
 * Connections — the two things a workspace has to wire up before content
 * flows: the AI that drafts posts, and the accounts they publish to. Laid out
 * as antwork.pen "WS · Connections v3" (desktop a9ILvN, mobile jU025): Social
 * accounts, Add a network, then Your AI; a workspace with no account yet
 * keeps Your AI on top. This is
 * where a brand-new account lands after signup, and where `/home` opens every
 * workspace afterwards, so it has to answer "what do I do first" without a
 * wizard on top of it.
 *
 * Both halves are the existing surfaces, not new ones: `InstallPanel` is the
 * same MCP client grid the public `/connect` page renders, and `SocialsTab` is
 * the same read-write account manager this route served when it was `/socials`. The
 * eight OAuth callbacks redirect back here with `?success=<platform>_connected`,
 * which `SocialsTab` already reads and toasts.
 */
export default function ConnectionsPage() {
  const params = useParams()
  const workspaceId = params.workspaceId as string
  const { currentWorkspace, loading, scheduledPosts, postsGlance } = useWorkspace()
  const { user, userProfile } = useAuth()
  const onboardingDoneHere = useOnboardingDone(user?.uid)
  const { socialAccounts, allAccounts, loading: accountsLoading } = useSocialAccounts()
  const t = useTranslations('connections')
  const router = useRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  /**
   * The account picker, opened by an OAuth callback landing back here with
   * `?select=<platform>&sessionId=<id>`.
   *
   * Lifted out of the URL into state on arrival, rather than derived from it
   * every render. The params are how the picker OPENS — the round trip leaves
   * the app entirely, so there is no component state left to open it with — but
   * they are a poor thing to keep it open with: closing would mean a navigation
   * just to hide a dialog, and a reload or a back button would reopen a
   * checkout session that has already been spent.
   *
   * Seeded from `readPendingPicker()` because this page is remounted on most
   * OAuth returns, AFTER the effect below has already stripped the params —
   * see `pending-picker.ts`. Without it the picker opened and vanished in the
   * same second, and the user was left on Connections with nothing connected.
   */
  // Where a connect that comes back here should finish, read once on arrival:
  // the consent page's first-account step, or a link an AI handed out in chat.
  // Both end on the step's "go back to <client>" screen rather than here. See
  // the forwarding effect further down.
  const [setupClient] = useState(() => readFirstAccountSetup())
  const [fromMcpLink] = useState(() => readMcpConnectOrigin())
  // The outcome as it arrived. SocialsTab strips `success` from the address bar
  // as soon as it has toasted, and `useSearchParams` follows that, so anything
  // that waits (the chat-link flow waits for the AI client's name) would find it
  // gone. On 2026-10-10 a Facebook connect from a Claude link landed here and
  // stayed, exactly that way.
  const [arrival] = useState(() => {
    if (typeof window === 'undefined') return { success: null, error: null, already: null, lostPages: null }
    const q = new URLSearchParams(window.location.search)
    return {
      success: q.get('success'),
      error: q.get('error'),
      already: q.get('already'),
      lostPages: q.get(LOST_PAGES_PARAM),
    }
  })
  const inFinishFlow = Boolean(setupClient) || fromMcpLink

  const [picker, setPicker] = useState<{
    platform: PickerPlatform
    sessionId: string
  } | null>(() => {
    const pending = readPendingPicker()
    return pending && isPickerPlatform(pending.platform)
      ? { platform: pending.platform, sessionId: pending.sessionId }
      : null
  })

  const closePicker = useCallback(() => {
    releasePendingPicker()
    setPicker(null)
  }, [])

  const clearPickerParams = useCallback(() => {
    const params = new URLSearchParams(window.location.search)
    params.delete('select')
    params.delete('sessionId')
    const search = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''))
  }, [])

  const selectParam = searchParams.get('select')
  const sessionIdParam = searchParams.get('sessionId')
  useEffect(() => {
    if (!isPickerPlatform(selectParam) || !sessionIdParam) return
    // Mid-flow, the picker opens on the step instead (forwarded below).
    if (inFinishFlow) return
    // Already connected from this session; reopening it can only 404.
    if (isPickerSessionSpent(sessionIdParam)) {
      clearPickerParams()
      return
    }
    holdPendingPicker(selectParam, sessionIdParam)
    // The round trip came back with an outcome, so it was not abandoned.
    // `SocialsTab` would otherwise find no `success`/`error` and say it was.
    clearPendingConnect()
    setPicker({ platform: selectParam, sessionId: sessionIdParam })
    // Strip them straight away. `history.replaceState` and not `router.replace`
    // because this page polls for MCP clients every few seconds and a
    // navigation mid-poll is churn for no gain — `SocialsTab` clears its own
    // `success` / `error` params the same way.
    clearPickerParams()
  }, [selectParam, sessionIdParam, clearPickerParams, inFinishFlow])

  /**
   * Connected. Hand off to the `?success=` channel `SocialsTab` already owns:
   * it toasts and reloads its list from that param, so the modal does not need
   * a second path into the same two behaviours.
   *
   * `router.replace` here, unlike the clear above, precisely BECAUSE it
   * notifies React — `useSearchParams` does not see a `replaceState`, so the
   * tab would never run its effect.
   */
  const handlePickerConnected = useCallback(
    (platform: PickerPlatform) => {
      closePicker()
      router.replace(`${pathname}?success=${platform}_connected`, { scroll: false })
    },
    [router, pathname, closePicker]
  )

  // The same refcounted loop `InstallPanel` runs — the hook shares one poller
  // across every consumer, so reading it here costs no extra requests.
  const connectedClients = useConnectedClientsPolling('authenticated', true)
  // claude.ai and Claude Desktop register as exactly "Claude"; Claude Code is
  // "Claude Code (<server>)" and gets its skills from the plugin instead.
  const claudeConnected = connectedClients?.some((c) => c.clientName === 'Claude') ?? false

  // Both buttons that say "connect an account" land on the picker. There is no
  // connect action without a platform to connect, so the honest thing for them
  // to do is take you to the choice rather than open a dialog that only asks it
  // again.
  //
  // Assigns `scrollTop` rather than calling `scrollIntoView` or `scrollTo`,
  // both of which are inert on this page. `scrollIntoView` stops walking up at
  // PageShell's `overflow-hidden` and never reaches the scrollport below it,
  // and any *smooth* scroll of the scrollport is cancelled before it lands —
  // the MCP client poll re-renders this page every few seconds, which kills an
  // animation in flight. Measured both; an instant jump is the only one that
  // actually moves.
  //
  // ...but a scroll is the whole effect only while there is somewhere to
  // scroll. The grid is already on screen often enough — a short page, a
  // settled AI step, a user who has scrolled — that "take you to the choice"
  // degrades into a button that does nothing, and the topbar's cannot opt out
  // of that the way the billing strip does by hiding: it is this page's
  // primary action and the only one a new account sees above the fold. So the
  // click ends in two things that land whether or not the scroll moved.
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  // Bumped to open "Add a network" as the panel (`SocialsTab` `openRequest`).
  const [openRequest, setOpenRequest] = useState(0)
  const ago = useAgo()
  const flashTimer = useRef<number | null>(null)
  const goToPicker = (source: 'topbar' | 'sidebar') => {
    const scroller = scrollerRef.current
    const target = document.getElementById('add-account')
    if (!scroller || !target) return

    activation.socialPickerReached(source)
    setOpenRequest((n) => n + 1)

    const offset =
      target.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop
    scroller.scrollTop = Math.max(0, offset - scroller.clientHeight / 2 + target.offsetHeight / 2)

    // Focus first, and it is the half that is not decoration: until now this
    // was a mouse-only control. A keyboard or screen-reader user pressed the
    // page's primary button, the focus ring stayed on it, and nothing was
    // announced — the grid it points at was reachable only by tabbing past
    // everything between. `#add-account` carries `tabIndex={-1}` for this.
    // `preventScroll` because the line above already chose the position.
    target.focus({ preventScroll: true })

    const flash = ['ring-2', 'ring-flame', 'ring-offset-4', 'ring-offset-paper', 'rounded-[6px]']
    target.classList.add(...flash, 'transition-shadow', 'duration-300')
    if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    flashTimer.current = window.setTimeout(() => {
      target.classList.remove(...flash)
      flashTimer.current = null
    }, 900)
  }

  // A flash in flight outlives this component on a fast navigation away, and
  // the callback then writes classes to a detached node. Harmless, but the
  // timer is ours.
  useEffect(
    () => () => {
      if (flashTimer.current !== null) window.clearTimeout(flashTimer.current)
    },
    []
  )

  /**
   * The sidebar's own "Add account" widget lands here with `?addAccount=1`
   * instead of calling `goToPicker` directly — it's a sibling component tree
   * (see `AppSidebar`), reachable only by navigation, so there is no shared
   * state to trigger a scroll with. Same param->effect->strip idiom as the
   * `select`/`sessionId` pair above, gated on `loading`/`currentWorkspace` (and
   * the target actually existing) the same way the visibility observer below
   * is, since a fresh navigation here can land mid-loading-screen before
   * `#add-account` exists yet.
   */
  const addAccountHandledRef = useRef(false)
  const addAccountParam = searchParams.get('addAccount')
  useEffect(() => {
    if (addAccountHandledRef.current || addAccountParam !== '1') return
    // `accountsLoading`: the sections are hidden until the accounts are in.
    if (loading || accountsLoading || !currentWorkspace || !document.getElementById('add-account')) return
    addAccountHandledRef.current = true
    goToPicker('sidebar')
    const params = new URLSearchParams(window.location.search)
    params.delete('addAccount')
    const search = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''))
  }, [addAccountParam, loading, accountsLoading, currentWorkspace])

  /**
   * A connect in a finish flow comes back here, because every OAuth callback
   * does, and goes on to the step instead:
   *
   * - success → the "connected, go back to <client>" screen;
   * - `select` (LinkedIn, Facebook, YouTube) → the step, which opens the
   *   picker itself, so the full app never flashes up behind it;
   * - a cancelled checkout → the step's list, with a note.
   *
   * Any other error stays here, where SocialsTab explains it. `searchParams`
   * still holds `success` on this render even after SocialsTab, a child whose
   * effect ran first, has stripped it from the address bar.
   *
   * The client to name: the step's own, or for a chat link (whose token does
   * not say which AI sent it) the user's most recently active AI client, once
   * the poll has answered. `undefined` while that is still loading.
   */
  const tFirst = useTranslations('firstAccount')
  // Never wait on the poll for long: if it is slow or fails, name no client
  // rather than leave the user here.
  const [clientWaitOver, setClientWaitOver] = useState(false)
  useEffect(() => {
    if (!fromMcpLink || setupClient) return
    const timer = window.setTimeout(() => setClientWaitOver(true), 2500)
    return () => window.clearTimeout(timer)
  }, [fromMcpLink, setupClient])
  const latestClient = connectedClients?.length
    ? [...connectedClients].sort((a, b) =>
        (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? '')
      )[0]
    : undefined
  const finishClient: string | null | undefined = setupClient
    ? setupClient
    : !fromMcpLink
      ? null
      : latestClient
        ? matchMcpClient(latestClient.clientName)?.name || latestClient.clientName
        : connectedClients !== null || clientWaitOver
          ? tFirst('yourAi')
          : undefined
  const successParam = searchParams.get('success') ?? arrival.success
  const errorParam = searchParams.get('error') ?? arrival.error
  const alreadyParam = searchParams.get('already') ?? arrival.already
  // A new account changes what the trial's end pauses: tell the trial banner
  // to recount now rather than from its ten-minute cache (`noteAccountConnected`).
  useEffect(() => {
    if (connectedPlatformFromSuccess(successParam) && !alreadyParam) noteAccountConnected()
  }, [successParam, alreadyParam])

  useEffect(() => {
    if (!finishClient) return
    const platform = connectedPlatformFromSuccess(successParam)
    // The same account came back (`already`, from the callback): nothing new
    // was connected, so stay here, where SocialsTab says so and offers the
    // switch, rather than on the step's "connected" screen.
    if (platform && alreadyParam) return
    // The same when the grant cut off Facebook Pages connected before: the
    // panel naming them and the way back are here.
    if (platform && arrival.lostPages) return
    if (platform) {
      clearMcpConnectOrigin()
      router.replace(firstAccountPath(finishClient, platform))
      return
    }
    if (isPickerPlatform(selectParam) && sessionIdParam) {
      // The round trip came back with an outcome, so it was not abandoned.
      clearPendingConnect()
      router.replace(firstAccountPath(finishClient, undefined, undefined, { select: selectParam, sessionId: sessionIdParam }))
      return
    }
    // A third account reaches Stripe from the step, and a Cancel there lands
    // here. Nothing went wrong, so it goes back to the list it came from;
    // SocialsTab, a child, has already counted the abandoned checkout.
    if (errorParam === 'account_billing_cancelled') {
      router.replace(firstAccountPath(finishClient, undefined, 'checkout_cancelled'))
    }
  }, [finishClient, successParam, errorParam, alreadyParam, arrival.lostPages, selectParam, sessionIdParam, router])

  // A new account answers three questions before it sees this page — see
  // `OnboardingQuestionnaire`. The questionnaire owns the stamp; this page only
  // reads it. Until 2026-09-24 this page wrote it, when an AI and an account
  // were both connected.
  //
  // Not mid finish flow, though (the step, or a chat link): a picker platform
  // (LinkedIn, Facebook, YouTube) comes back here to choose its account, and
  // the questionnaire in front of it would stall the step. It is asked on the
  // next visit instead.
  //
  // Nor once this browser has seen the account finish it, in this tab or
  // another (`useOnboardingDone`): the profile in hand can predate that
  // submit, and a second tab, or a second workspace reached before the refresh
  // lands, would otherwise ask all three questions again.
  const needsQuestionnaire = needsOnboardingQuestionnaire({
    profileLoaded: Boolean(userProfile),
    completedAt: userProfile?.onboardingCompletedAt,
    inFinishFlow,
    doneLocally: onboardingDoneHere,
  })
  // Web onboarding v2 in place of the questionnaire, behind its PostHog flag.
  // Someone already part-way through it stays in it whatever the flag says now.
  const midWebOnboarding = Boolean(userProfile?.onboardingFlow)
  const webOnboardingFlag = useWebOnboardingV2(needsQuestionnaire && !midWebOnboarding)
  const webOnboarding = midWebOnboarding || webOnboardingFlag === true

  if (loading || !currentWorkspace || (needsQuestionnaire && !midWebOnboarding && webOnboardingFlag === null)) {
    return (
      // Inline and shrinkable: the full-height loader pushed the phone's tab
      // bar off the screen, and it jumped back when the page came.
      <div className="flex flex-1 min-h-0 items-center justify-center w-full bg-paper">
        <BrandedLoading variant="inline" />
      </div>
    )
  }

  if (needsQuestionnaire && webOnboarding) {
    // A connect that came back with something to say (an error, a notice, the
    // same account again) is explained by the account manager, as it is
    // outside the flow; a plain success is shown by the flow's own list.
    const advice = Boolean(arrival.error || arrival.already || searchParams.get('notice'))
    // Both flows cover the window (`fixed`), which leaves this place in the
    // layout empty: held open, or the phone's tab bar jumps to the top.
    return (
      <div className="flex-1 min-h-0">
        <WebOnboardingFlow
          outcomeAdvice={advice ? <SocialsTab workspaceId={workspaceId} openRequest={openRequest} /> : undefined}
        />
        {picker && (
          <AccountPickerModal
            platform={picker.platform}
            sessionId={picker.sessionId}
            workspaceId={workspaceId}
            onClose={closePicker}
            onConnected={handlePickerConnected}
          />
        )}
      </div>
    )
  }

  if (needsQuestionnaire) {
    return (
      <div className="flex-1 min-h-0">
        <OnboardingQuestionnaire />
      </div>
    )
  }

  const aiRows = aiClientRows(connectedClients ?? [])
  // The old flow strip (AI → Antwork → networks), folded into the subtitle:
  // how many accounts, how many need you, when the AI last worked.
  const latestAi = aiRows.find((r) => r.lastActiveAt)
  const needYou = allAccounts.filter((a) => blockedKind(a) !== null).length
  const subtitleAi = latestAi
    ? t('subtitleAiUsed', { client: latestAi.name, ago: ago(latestAi.lastActiveAt) ?? '' })
    : t('subtitleNoAi')
  const subtitle = (
    <>
      {t('subtitleAccounts', { count: allAccounts.length })}
      {needYou > 0 && ` · ${t('subtitleNeedYou', { count: needYou })}`}
      {/* Its room only until the AI clients have been read: the words are about
          as long either way, so the line does not wrap later. */}
      <span className={connectedClients === null ? 'invisible' : undefined}>{` · ${subtitleAi}`}</span>
      {` · ${currentWorkspace.name}`}
    </>
  )

  const aiSection = (
    <section id="connect-ai" className="flex flex-col gap-2.5 scroll-mt-6" aria-labelledby="your-ai-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex items-baseline gap-3 min-w-0">
          <h2 id="your-ai-title" className="font-sans text-[14px] font-semibold text-ink">
            {t('aiSection.title')}
          </h2>
          {aiRows.length > 0 && (
            <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-ink-soft">
              {t('aiSection.connectedCount', { count: aiRows.length })}
            </span>
          )}
        </div>
        <p className="hidden sm:block font-sans text-[12.5px] text-ink-soft">{t('aiSection.sub')}</p>
      </div>
      <AiClientsTable
        clients={connectedClients}
        hideFirstPrompt={socialAccounts.length > 0 && scheduledPosts.length === 0 && !postsGlance?.hasPosts}
        footer={claudeConnected ? <ClaudeSkillStrip /> : undefined}
      />
    </section>
  )

  // Accounts first: once a workspace has them, they are what breaks. A
  // brand-new one (no account yet) keeps the AI on top, the notes' suggestion
  // on antwork.pen jXPTE.
  const accountsFirst = allAccounts.length > 0

  return (
    <PageShell bleed>
      <div ref={scrollerRef} className="flex-1 min-h-0 overflow-auto">
        <div className="w-full max-w-[1200px] px-4 sm:px-6 md:px-7 pt-6 md:pt-8 pb-12 flex flex-col gap-8">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 flex flex-col gap-1">
              <h1 className="font-ibm-plex font-light text-[24px] leading-[1.15] tracking-[-0.01em] text-ink">
                {t('title')}
              </h1>
              <p className="font-sans text-[13px] text-ink-soft">{subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {/* Slack notifications (drafts, approvals, failures in a Slack
                  channel) live on their own page, linked from here rather
                  than the sidebar. Not the Slack network below, which
                  publishes posts to a channel. */}
              <Link href={`/workspace/${workspaceId}/slack` as never} className={flatButtonClass()}>
                <SlackMark className="w-[13px] h-[13px] shrink-0" />
                {t('slackNotifications')}
              </Link>
              {/* New tab: this is the onboarding page, and a reader who leaves it
                  for the docs in the same tab rarely finds the way back. */}
              <Link
                href="/docs/mcp"
                target="_blank"
                rel="noopener noreferrer"
                className={flatButtonClass('neutral', 'sm', 'hidden sm:inline-flex')}
              >
                <BookOpen className="w-[13px] h-[13px] shrink-0 text-ink-soft" />
                {t('docs')}
                <ArrowUpRight className="w-3 h-3 shrink-0 text-ink-soft" />
              </Link>
              <button type="button" onClick={() => goToPicker('topbar')} className={flatButtonClass('primary')}>
                <Plus className="w-3.5 h-3.5 shrink-0" />
                {t('connect')}
              </button>
            </div>
          </header>

          {/* Setup is done and nothing is drafted: the next step is in the
              AI, so say what to ask it, above the sections that are finished. */}
          <SetupCompletePrompt accounts={socialAccounts} />

          {/* The order depends on the account count, so neither section shows
              until it is known: drawn first as "0 accounts" under the AI
              section, the accounts then swapped above it and moved the whole
              page. SocialsTab stays mounted (hidden), since it handles the
              connect round trip's return. */}
          {accountsLoading && <BrandedLoading variant="inline" className="py-12" />}

          {!accountsLoading && !accountsFirst && aiSection}

          <div className={accountsLoading ? 'hidden' : 'contents'}>
            <SocialsTab workspaceId={workspaceId} openRequest={openRequest} />
          </div>

          {!accountsLoading && accountsFirst && aiSection}
        </div>
      </div>

      {picker && (
        <AccountPickerModal
          platform={picker.platform}
          sessionId={picker.sessionId}
          workspaceId={workspaceId}
          onClose={closePicker}
          onConnected={handlePickerConnected}
        />
      )}
    </PageShell>
  )
}
