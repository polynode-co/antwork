'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname, useParams, useRouter, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { SocialsTab } from '@/components/workspace/socials-tab'
import { InstallPanel, useConnectedClientsPolling } from '@/components/onboarding/install-panel'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { PageShell } from '@/components/ui/app-page'
import { StepCard, StepPill } from '@/components/connections/step-card'
import { OnboardingQuestionnaire } from '@/components/onboarding/onboarding-questionnaire'
import { AccountBillingBar } from '@/components/connections/account-billing-bar'
import { ClaudeSkillStrip } from '@/components/connections/claude-skill-strip'
import { SetupCompletePrompt } from '@/components/onboarding/setup-complete-prompt'
import { useSubscription } from '@/hooks/use-subscription'
import { normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import {
  AccountPickerModal,
  isPickerPlatform,
  type PickerPlatform,
} from '@/components/connections/account-picker-modal'
import { RaisedButton } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'
import {
  holdPendingPicker,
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
import { matchMcpClient } from '@/lib/mcp-install'
import { Link } from '@/i18n/routing'
import { BookOpen, Check, Loader, Plus } from 'lucide-react'

/**
 * Connections — the two things a workspace has to wire up before content
 * flows: the AI that drafts posts, and the accounts they publish to. This is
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
  const { currentWorkspace, workspaces, loading, scheduledPosts } = useWorkspace()
  const { userProfile } = useAuth()
  const { socialAccounts } = useSocialAccounts()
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
    if (typeof window === 'undefined') return { success: null, error: null, already: null }
    const q = new URLSearchParams(window.location.search)
    return { success: q.get('success'), error: q.get('error'), already: q.get('already') }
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

  // "I won't be using an AI", read straight off the profile rather than lifted
  // out of `InstallPanel`. The panel keeps its own optimistic copy so the click
  // feels instant, but the durable answer is `aiOptOutAt` on the user document,
  // which is what makes the choice survive a reload and a second device. The
  // panel awaits `refreshUserProfile()` after saving, so this catches up a beat
  // later without any state plumbed between the two.
  const aiOptedOut = Boolean(userProfile?.aiOptOutAt)

  // The same refcounted loop `InstallPanel` runs — the hook shares one poller
  // across every consumer, so reading it here costs no extra requests.
  //
  // Disabled once the user has opted out, matching the panel: there is nothing
  // to listen for, and leaving it running was the page polling forever for a
  // client the user has said is never coming.
  const connectedClients = useConnectedClientsPolling('authenticated', !aiOptedOut)
  const aiConnected = (connectedClients?.length ?? 0) > 0
  // claude.ai and Claude Desktop register as exactly "Claude"; Claude Code is
  // "Claude Code (<server>)" and gets its skills from the plugin instead.
  const claudeConnected = connectedClients?.some((c) => c.clientName === 'Claude') ?? false

  // The AI step is satisfied either way. Connecting a client is the happy path;
  // saying you will not use one is a deliberate, durable answer to the same
  // question, and a step you have answered is a step that is done. Only silence
  // leaves it open.
  const aiSettled = aiConnected || aiOptedOut

  // Read here rather than threaded through the accounts step: the badge above
  // the step needs it too, and both want the same number.
  const { subscription } = useSubscription()
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)

  // Billing is owner-wide; `socialAccounts` above is this workspace only. The
  // accounts step already queries both, so it reports rather than us asking
  // Firestore the same question twice.
  const [billing, setBilling] = useState<{
    connectedCount: number
    usageBilled: boolean
    maxAccounts: number | null
  } | null>(null)
  const handleAccountsChange = useCallback(
    (next: { connectedCount: number; usageBilled: boolean; maxAccounts: number | null }) =>
      setBilling((prev) =>
        prev &&
        prev.connectedCount === next.connectedCount &&
        prev.usageBilled === next.usageBilled &&
        prev.maxAccounts === next.maxAccounts
          ? prev
          : next
      ),
    []
  )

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
  const flashTimer = useRef<number | null>(null)
  const goToPicker = (source: 'topbar' | 'billing_strip' | 'sidebar') => {
    const scroller = scrollerRef.current
    const target = document.getElementById('add-account')
    if (!scroller || !target) return

    activation.socialPickerReached(source)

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
    if (loading || !currentWorkspace || !document.getElementById('add-account')) return
    addAccountHandledRef.current = true
    goToPicker('sidebar')
    const params = new URLSearchParams(window.location.search)
    params.delete('addAccount')
    const search = params.toString()
    window.history.replaceState({}, '', window.location.pathname + (search ? `?${search}` : ''))
  }, [addAccountParam, loading, currentWorkspace])

  // ...which is worth offering only when the picker is off screen. The billing
  // strip is the footer of the same card the picker heads, so on any normal
  // desktop viewport both are visible at once and "Add another account" was a
  // primary button that scrolled you to something already in front of you —
  // indistinguishable from a broken click. Watch the target and drop the button
  // while it is in view; the strip's real job is the price line beside it.
  const [pickerVisible, setPickerVisible] = useState(true)
  useEffect(() => {
    const target = document.getElementById('add-account')
    const scroller = scrollerRef.current
    if (!target || !scroller) return
    const observer = new IntersectionObserver(
      ([entry]) => setPickerVisible(entry.isIntersecting),
      { root: scroller }
    )
    observer.observe(target)
    return () => observer.disconnect()
    // Not `[]`: this page returns a loading screen until the workspace lands,
    // so on first mount neither the target nor the scrollport exists yet. The
    // deps are what flips that early return.
  }, [loading, currentWorkspace])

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
  useEffect(() => {
    if (!finishClient) return
    const platform = connectedPlatformFromSuccess(successParam)
    // The same account came back (`already`, from the callback): nothing new
    // was connected, so stay here, where SocialsTab says so and offers the
    // switch, rather than on the step's "connected" screen.
    if (platform && alreadyParam) return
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
  }, [finishClient, successParam, errorParam, alreadyParam, selectParam, sessionIdParam, router])

  // A new account answers three questions before it sees this page — see
  // `OnboardingQuestionnaire`. The questionnaire owns the stamp; this page only
  // reads it. Until 2026-09-24 this page wrote it, when an AI and an account
  // were both connected.
  //
  // Not mid finish flow, though (the step, or a chat link): a picker platform
  // (LinkedIn, Facebook, YouTube) comes back here to choose its account, and
  // the questionnaire in front of it would stall the step. It is asked on the
  // next visit instead.
  const needsQuestionnaire =
    Boolean(userProfile) && !userProfile?.onboardingCompletedAt && !inFinishFlow

  if (loading || !currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full w-full bg-paper">
        <BrandedLoading />
      </div>
    )
  }

  if (needsQuestionnaire) {
    return <OnboardingQuestionnaire />
  }

  return (
    <PageShell bleed>
      {/* Topbar. The rule runs the full width of the content area while the bar's
          own contents sit in the same 1280px column as the body, so the title
          lines up with the copy under it on a wide screen. */}
      <div className="shrink-0 border-b border-[#D8D3C9]">
        <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6 md:px-8 py-4 flex items-center justify-between gap-5">
          <div className="flex items-center gap-3.5 min-w-0">
            <h1 className="font-ibm-plex text-[22px] font-bold text-ink shrink-0">{t('title')}</h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* New tab: this is the onboarding page, and a reader who leaves it
                for the docs in the same tab rarely finds the way back. */}
            <Link
              href="/docs/mcp"
              target="_blank"
              rel="noopener noreferrer"
              className="hidden sm:inline-flex items-center gap-2 px-[13px] py-[9px] bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] font-sans text-[13px] text-ink-soft hover:border-ink hover:text-ink transition-colors"
            >
              <BookOpen className="w-[13px] h-[13px] shrink-0 text-[#8C857D]" />
              {t('docs')}
            </Link>
            <RaisedButton
              variant="primary"
              onClick={() => goToPicker('topbar')}
              className="gap-2 px-4 py-2.5 rounded-[4px] font-sans text-[13px] font-semibold"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              {t('connect')}
            </RaisedButton>
          </div>
        </div>
      </div>

      <div ref={scrollerRef} className="flex-1 min-h-0 overflow-auto">
        <div className="mx-auto w-full max-w-[1280px] px-4 sm:px-6 md:px-8 py-6 pb-8 flex flex-col gap-[22px]">
          {/* No status card beside the intro: the header's setup badge and
              each step's own pill already say what is missing, and the
              five-step checklist lives on Home. */}
          <p className="font-sans text-[14px] leading-[22px] text-ink-soft max-w-[640px]">
            {t('subtitle')}
          </p>

          {/* Setup is done and nothing is drafted: the next step is in the
              AI, so say what to ask it, above the steps that are finished. */}
          <SetupCompletePrompt accounts={socialAccounts} />

          <StepCard
            id="connect-ai"
            step={1}
            title={t('ai.title')}
            description={t('ai.body')}
            footer={claudeConnected ? <ClaudeSkillStrip /> : undefined}
            status={
              <StepPill
                icon={aiSettled ? Check : Loader}
                label={
                  aiConnected
                    ? t('setup.connected')
                    : aiOptedOut
                      ? t('setup.notUsing')
                      : t('ai.listening')
                }
                tone={aiSettled ? 'done' : 'pending'}
                // A spinner is a promise that something is still coming. Once
                // the user has said they are not connecting one, nothing is.
                spin={!aiSettled}
              />
            }
          >
            {/* No `onContinue`: this is where a new account already lands, so
                there is nowhere to move them on to. */}
            {/* `hideIdleStatus`: the step head above carries the LISTENING pill,
                and the panel was repeating it a few pixels lower. */}
            {/* `hideFirstPrompt` once an account exists: the setup-complete
                card above carries a prompt for that account instead. */}
            <InstallPanel
              mode="authenticated"
              hideHeader
              hideIdleStatus
              hideFirstPrompt={socialAccounts.length > 0 && scheduledPosts.length === 0}
            />
          </StepCard>

          <StepCard
            step={2}
            title={t('socials.title')}
            description={t('socials.body')}
            status={
              <span className="font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#8C857D] whitespace-nowrap">
                {/* The badge quotes a price. A comped account has none, so it
                    states what is true instead of a number that will never be
                    charged. A Free/Pro plans user sees their tier's limit; the
                    per-account price is for users still on that model. */}
                {subscription?.plans
                  ? subscription.plans.accountLimit === null
                    ? t('socials.pricingIncluded')
                    : t('socials.pricingPlans', { limit: subscription.plans.accountLimit })
                  : allowance === null
                    ? t('socials.pricingIncluded')
                    : t('socials.pricing')}
              </span>
            }
            footer={
              billing && (
                <AccountBillingBar
                  connectedCount={billing.connectedCount}
                  usageBilled={billing.usageBilled}
                  maxAccounts={billing.maxAccounts}
                  allowance={allowance}
                  workspaceCount={workspaces.length}
                  onAdd={pickerVisible ? undefined : () => goToPicker('billing_strip')}
                />
              )
            }
          >
            <SocialsTab workspaceId={workspaceId} onAccountsChange={handleAccountsChange} />
          </StepCard>
        </div>
      </div>

      {picker && (
        <AccountPickerModal
          platform={picker.platform}
          sessionId={picker.sessionId}
          onClose={closePicker}
          onConnected={handlePickerConnected}
        />
      )}
    </PageShell>
  )
}
