'use client'

import React, { useEffect, useEffectEvent, useRef, useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { Link } from '@/i18n/routing'
import { useLocale, useTranslations } from 'next-intl'
import { isBillableAccount } from '@/lib/socials/billable-account'
import { useSubscription } from '@/hooks/use-subscription'
import { normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { PLANS } from '@/lib/billing/entitlements'
import { NETWORKS_PARAM, SETUP_PARAM, parseNetworks } from '@/lib/connections/first-account-setup'
import { isTouchDevice } from '@/lib/touch-device'
import { useAuth } from '@/components/auth/auth-context'
import { isBrandNewAuthUser } from '@/lib/auth-metadata'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { matchMcpClient } from '@/lib/mcp-install'
import { activation, authAnalytics, trackEvent } from '@/lib/analytics'
import { classifyAuthFailure } from '@/lib/auth-error'
import { EVENTS } from '@/lib/events'
import { msUntilConsentExpiry } from '@/lib/oauth-consent-expiry'
import { aiToolForClient, type ActiveSocial, type FoundVia } from '@/lib/onboarding-questionnaire'
import { FoundViaSelect } from '@/components/onboarding/found-via-select'
import { ActiveSocialsPicker } from '@/components/onboarding/active-socials-picker'
import { ArrowRight, Check, Eye, Pencil, Send, ImageIcon, Lock, Shield, Mail, Loader2, Copy, Unlink, Gift } from 'lucide-react'
import { fetchOwnedAccounts } from '@/lib/socials/workspace-accounts-client'

interface ScopeInfo {
  /** Message key under `oauthConsent.scopes` for the label and description. */
  key: string
  icon: React.ComponentType<{ className?: string }>
}

const SCOPE_INFO: Record<string, ScopeInfo> = {
  read: { key: 'read', icon: Eye },
  write: { key: 'write', icon: Pencil },
  publish: { key: 'publish', icon: Send },
  media: { key: 'media', icon: ImageIcon },
}

/**
 * The one scope that leaves the building.
 *
 * Read, write and media all stay inside Antwork — the worst case is a bad
 * draft nobody sees. `publish` puts text on the user's real social accounts
 * under their own name, which is the only item on this list they cannot
 * quietly undo. It gets the tinted row and the GOES PUBLIC tag so it is not
 * read at the same speed as the other three.
 */
const OUTWARD_FACING_SCOPE = 'publish'

/**
 * How long a desktop approval waits on the "send this first" screen before it
 * hands back on its own.
 *
 */
const HOLD_SECONDS = 10

/** Two hexes the surface palette has no token for; both are already written
 *  inline elsewhere (see the posts and calendar pages). */
const LABEL = 'text-[#8C857D]'
const BORDER_STRONG = 'border-[#D8D3C9]'

/** Mono eyebrow: the design language's signature label. */
const EYEBROW = `font-mono text-[10px] font-semibold uppercase tracking-[0.14em] ${LABEL}`
const QUESTION_FIELD = `w-full h-10 px-3 bg-paper border-[1.5px] ${BORDER_STRONG} rounded-[4px] text-[13.5px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink transition-colors disabled:opacity-50`

/**
 * The dead-end recovery card: the broken pairing lockup, a cause box, and two
 * ways back into the product. Shared by the two states this page cannot fix
 * from here — a link that arrived without its code (`invalid`), and a code that
 * expired while the user signed in (`expired`). The chrome is identical; the
 * copy comes from the matching message namespace. The client label differs per
 * caller (the invalid screen may have no real client), so it is passed in.
 */
function BrokenPairingCard({
  variant,
  clientLabel,
}: {
  variant: 'invalid' | 'expired'
  clientLabel: string
}) {
  const t = useTranslations('oauthConsent')
  return (
    <div className="min-h-screen bg-paper flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-[520px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)]">
        <div className="flex flex-col items-center gap-[18px] px-9 pt-[34px] pb-[26px]">
          {/* The pairing lockup, broken: same two tiles, same dotted run,
              with the link missing from the middle. */}
          <div className="flex items-center gap-[13px]">
            <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center">
              <Image src="/logo.svg" alt="Antwork" width={22} height={22} priority />
            </div>
            <div className="flex items-center gap-1" aria-hidden>
              <span className="w-[3px] h-[3px] rounded-full bg-flame" />
              <Unlink className="w-3.5 h-3.5 text-[#C9C4B8]" strokeWidth={2} />
              <span className="w-[3px] h-[3px] rounded-full bg-[#D5D0C5]" />
            </div>
            <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-dashed border-[#C9C4B8] rounded-[4px] flex items-center justify-center">
              <span className="font-ibm-plex text-[20px] font-bold text-[#B5B0A5]">?</span>
            </div>
          </div>

          <div className="w-full flex flex-col items-center gap-[9px]">
            <p className={EYEBROW}>{t(`${variant}.eyebrow`)}</p>
            <h1 className="w-full font-ibm-plex text-[30px] leading-[33px] font-bold text-ink text-center">
              {t(`${variant}.title`)}
            </h1>
            <p className="w-full text-[14.5px] leading-[22px] text-ink-soft text-center">
              {t(`${variant}.body`)}
            </p>
          </div>
        </div>

        <div className="px-9 pb-7">
          <div className={`text-left bg-band border ${BORDER_STRONG} rounded-[4px] px-4 py-3.5`}>
            <p className={`${EYEBROW} mb-2`}>{t(`${variant}.causeLabel`)}</p>
            <p className="text-[13px] leading-5 text-ink-soft">{t(`${variant}.cause`, { client: clientLabel })}</p>
          </div>
        </div>

        <div className={`flex items-center gap-3 px-9 pt-[18px] pb-5 bg-band border-t-[1.5px] ${BORDER_STRONG} rounded-b-[3px]`}>
          <Link href="/home" className={raisedButtonClass('neutral', 'md', 'flex-1 justify-center')}>
            {t('ctaApp')}
          </Link>
          <Link href="/automate" className={raisedButtonClass('primary', 'md', 'flex-1 justify-center')}>
            {t('ctaSetup')}
            <ArrowRight className="w-[15px] h-[15px]" />
          </Link>
        </div>
      </div>

      <p className="text-center text-[12.5px] text-ink-muted mt-7">
        <Link href="/docs/mcp" className="text-flame font-semibold hover:underline">
          {t('docsLink')} →
        </Link>
      </p>
    </div>
  )
}

export default function OAuthConsentPage() {
  const t = useTranslations('oauthConsent')
  const searchParams = useSearchParams()
  const { user, userProfile, loading: authLoading, sendSignInLink, signInWithGoogle, logout } = useAuth()
  const [foundVia, setFoundVia] = useState<FoundVia | ''>('')
  const [foundViaOther, setFoundViaOther] = useState('')
  const [activeSocials, setActiveSocials] = useState<ActiveSocial[]>([])
  const [activeSocialsOther, setActiveSocialsOther] = useState('')
  const asksQuestions = Boolean(userProfile && !userProfile.onboardingCompletedAt)
  const asksSource = asksQuestions && !userProfile?.foundViaAnsweredAt
  const questionsAnswered = (!asksSource || foundVia !== '') && activeSocials.length > 0
  const pickedNetworks = parseNetworks(activeSocials.join(','))
  /** An approved connection waiting on the questions: where to send them, and whether to hold first. */
  const [afterQuestions, setAfterQuestions] = useState<{ uri: string; hold: boolean } | null>(null)
  const afterQuestionsRef = useRef<{ uri: string; hold: boolean } | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [codeExpired, setCodeExpired] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)
  const [promptCopied, setPromptCopied] = useState(false)
  // A desktop approval, held so the first request can be copied before the
  // hand-back. The ref is what the timers read; the state is what renders.
  const [pendingRedirect, setPendingRedirect] = useState<string | null>(null)
  const heldRedirect = useRef<string | null>(null)
  const [secondsLeft, setSecondsLeft] = useState(HOLD_SECONDS)
  const [continuing, setContinuing] = useState(false)
  const locale = useLocale()

  /**
   * Whether this account has anything for the AI to post to.
   *
   * `null` until known, and the step is only offered on a definite `false`:
   * the cost of a wrong yes is a tab nobody needed. Billable-or-live accounts
   * count, the same rule as the allowance, so a disconnected one does not.
   * See `first-account-setup.ts` for why the step is a tab.
   */
  const [hasAccounts, setHasAccounts] = useState<boolean | null>(null)
  //
  // Re-checked whenever this tab comes back into view. Signing up here opens
  // the app in another tab, and a user who connects an account there and
  // returns to click Allow must not be answered from the first read (see
  // `FROM_CONSENT_PARAM`).
  useEffect(() => {
    if (!user) return
    let cancelled = false
    const check = () => {
      fetchOwnedAccounts(user)
        .then((accounts) => {
          if (!cancelled) setHasAccounts(accounts.some((d) => isBillableAccount(d)))
        })
        .catch(() => {
          // error-reporting: log-only — unknown reads as "has accounts", which
          // only means the step is not offered; Allow works the same.
          if (!cancelled) setHasAccounts(true)
        })
    }
    check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [user])
  const needsFirstAccount = hasAccounts === false
  // The step is a second tab, which only works where tabs are real. On a phone
  // it took over the connector's sign-in view and Claude never got the hand-back
  // (see `touch-device.ts`), so there the page hands back exactly as it did
  // before the step existed. Lazy, not an effect: nothing that reads it renders
  // before auth resolves, which is client-side only.
  const [opensTabs] = useState(() => !isTouchDevice())
  // Only for an account created in the last day (decided 2026-11-10): an
  // existing user with nothing connected gets the plain hand-back, no tab.
  const brandNew = isBrandNewAuthUser(user?.metadata)
  const offersSetupStep = needsFirstAccount && opensTabs && brandNew

  // This user's allowance, never the default: a comped account has no "first
  // N free", and saying so would be wrong. Signed out it is the default, which
  // is what a reader with no account yet gets.
  const { subscription } = useSubscription()
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)

  // Inline sign-in state. We send a passwordless magic link whose continue URL
  // is this exact consent page (code/client_id preserved), so clicking it
  // returns the user here already signed in — no double hard-nav through /login.
  const [signInEmail, setSignInEmail] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [linkSent, setLinkSent] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)

  const code = searchParams.get('code') || ''
  const clientId = searchParams.get('client_id') || ''
  const rawClientName = searchParams.get('client_name') || ''
  const clientName = rawClientName || 'Unknown App'
  const scope = searchParams.get('scope') || 'read write'
  const clientLogoParam = searchParams.get('client_logo') || ''
  const expiresAtParam = searchParams.get('expires_at')

  // Both are required to render a real request; see the invalid-link screen
  // below and the `had_params` property on `mcp_consent_viewed`.
  const hasRequestParams = Boolean(code && clientId)

  const scopes = scope.split(' ').filter(Boolean)
  const clientInitial = (clientName || '?')[0].toUpperCase()
  // Server-side sanitizes logo_uri to https only, but re-validate here so a
  // tampered URL (e.g. javascript:, data:) can't reach the <img> src.
  const remoteLogoUrl = clientLogoParam.startsWith('https://') ? clientLogoParam : ''
  // A known client shows its bundled asset first: many hosts (Claude.ai,
  // Claude Code, ChatGPT…) send no `logo_uri`, and Make sends a white mark that
  // vanishes on this screen. The remote logo is for clients we do not know.
  const localLogoUrl = matchMcpClient(clientName)?.logo ?? ''
  const clientLogoUrl = localLogoUrl || remoteLogoUrl
  const [logoFailed, setLogoFailed] = useState(false)
  const showClientLogo = Boolean(clientLogoUrl) && !logoFailed

  // Magic-link, Google, and GitHub sign-ins all yield verified identities, so
  // any signed-in user is ready to authorize.
  const isAuthenticated = Boolean(user)

  // The first request to send, matched to where the account is: with nothing
  // connected, the install panel's prompt (`aiNative.firstPrompt.prompt`, same
  // words, kept in this namespace so the page reads one), which asks the AI to
  // connect an account first; otherwise a plain first draft.
  const firstPrompt = needsFirstAccount ? t('firstPromptNoAccounts') : t('firstPromptExample')
  const copyClientId = matchMcpClient(rawClientName)?.id ?? 'other'

  /**
   * Hands a held approval back to the client, from the Continue click, the
   * countdown, or the consent deadline.
   *
   * The first-account step opens here, no longer on Allow: a tab opened then
   * took focus and hid the screen that says what to send. A click can always
   * open it. The countdown and the deadline are not gestures, so there the tab
   * is tried only while the browser still counts the page as activated, and
   * otherwise skipped rather than tripping the popup blocker. The no-accounts
   * prompt and the MCP tools' `nextStep` both lead to connecting an account,
   * so a skipped tab costs a detour, not the account.
   */
  const continueToClient = (trigger: 'click' | 'timer' | 'expiry') => {
    const target = heldRedirect.current
    if (!target) return
    heldRedirect.current = null
    setContinuing(true)
    const activated = trigger === 'click' || (navigator.userActivation?.isActive ?? false)
    if (offersSetupStep && activated) {
      // Through /home, which settles a seconds-old account before forwarding
      // `setup` (see `first-account-setup.ts`).
      const prefix = locale === 'en' ? '' : `/${locale}`
      window.open(
        `${prefix}/home?${SETUP_PARAM}=${encodeURIComponent(matchMcpClient(rawClientName)?.name || clientName)}` +
          // The networks they just said they post on, listed first in the step.
          (pickedNetworks.length ? `&${NETWORKS_PARAM}=${pickedNetworks.join(',')}` : ''),
        '_blank'
      )
    }
    window.location.href = target
    // Same fallback as the instant hand-back: a custom-scheme or localhost
    // redirect leaves the browser here.
    setTimeout(() => setAuthorized(true), 1500)
  }
  const onHoldElapsed = useEffectEvent(() => continueToClient('timer'))
  const onHeldApprovalExpiring = useEffectEvent(() => continueToClient('expiry'))

  /** Record the answers (unless the deadline cut in first), then hand back as Allow would have. */
  const finishQuestions = (answered: boolean) => {
    const next = afterQuestionsRef.current
    if (!next) return
    afterQuestionsRef.current = null
    if (answered && user) {
      const tool = aiToolForClient(matchMcpClient(rawClientName)?.id)
      const answers = {
        ...(asksSource ? { foundVia, foundViaOther } : {}),
        aiTools: [tool ?? 'other'],
        aiToolsOther: tool ? '' : clientName,
        activeSocials,
        activeSocialsOther,
      }
      // `keepalive` so it survives the redirect below; the hand-back never
      // waits on, or fails because of, this write.
      void user
        .getIdToken()
        .then((idToken) =>
          fetch('/api/user/onboarding', {
            method: 'POST',
            keepalive: true,
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
            body: JSON.stringify({ outcome: 'completed', answers }),
          })
        )
        .catch(() => {
          // error-reporting: log-only — an unrecorded answer costs one data
          // point; the route reports its own server-side failures.
        })
    }
    if (next.hold) {
      heldRedirect.current = next.uri
      setPendingRedirect(next.uri)
      setAfterQuestions(null)
      return
    }
    window.location.href = next.uri
    // Same fallback as the instant hand-back: a custom-scheme or localhost
    // redirect leaves the browser here.
    setTimeout(() => setAuthorized(true), 1500)
  }
  const onQuestionsExpiring = useEffectEvent(() => finishQuestions(false))

  useEffect(() => {
    if (!pendingRedirect || continuing) return
    if (secondsLeft <= 0) {
      onHoldElapsed()
      return
    }
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000)
    return () => clearTimeout(timer)
  }, [pendingRedirect, continuing, secondsLeft])

  // Fire once per mount, as soon as auth has resolved. `mcp_consent_decided`
  // alone only ever describes people who reached a decision, so a visitor who
  // arrives from a connector and gets stuck signing in is invisible — which is
  // how the One Tap redirect bug survived: it could only be found by hitting
  // it in person. Paired with `mcp_consent_decided`, the gap between the two
  // IS the abandonment rate.
  //
  // `was_signed_in` splits the two populations that behave completely
  // differently here: an existing user just clicks approve, while a new one has
  // to get through a signup first.
  //
  // `had_params` is false when the link arrived without its `code` and
  // `client_id`, i.e. the visitor got the invalid-link screen rather than a
  // real authorization request. Those two are the same event and were
  // previously indistinguishable: `client_name` falls back to 'Unknown App'
  // on that path, which is also what a client that registered without a name
  // sends. The prd case on 2026-08-30 could only be found by reading Cloud Run
  // logs next to PostHog by hand. Split out, `had_params: false` is the rate
  // at which authorization links reach us stripped, and it belongs in the
  // denominator of neither the consent funnel nor the abandonment gap.
  const consentViewTracked = useRef(false)
  useEffect(() => {
    if (authLoading || consentViewTracked.current) return
    consentViewTracked.current = true
    trackEvent(EVENTS.MCP_CONSENT_VIEWED, {
      client_name: clientName,
      was_signed_in: isAuthenticated,
      had_params: hasRequestParams,
    })
  }, [authLoading, isAuthenticated, clientName, hasRequestParams])

  // Swap to the restart screen the moment the request dies, instead of letting
  // the user click Authorize on it. Refs, not state, so a click does not reset
  // the timer: a decision already in flight owns the outcome (the callback's
  // `authorization_expired` answer lands on the same screen), and one that
  // succeeded must never be overwritten by a stale deadline.
  const decisionInFlight = useRef(false)
  const redirected = useRef(false)
  const expiryTracked = useRef(false)
  useEffect(() => {
    const remaining = msUntilConsentExpiry(expiresAtParam, Date.now())
    if (remaining === null) return
    const timer = setTimeout(() => {
      // An approval held on the first-request screen already went through; the
      // deadline only cuts its countdown short, it never strands it.
      if (heldRedirect.current) {
        onHeldApprovalExpiring()
        return
      }
      if (afterQuestionsRef.current) {
        onQuestionsExpiring()
        return
      }
      if (decisionInFlight.current || redirected.current) return
      if (!expiryTracked.current) {
        expiryTracked.current = true
        trackEvent(EVENTS.MCP_CONSENT_EXPIRED, { client_name: clientName, detected_by: 'timer' })
      }
      setCodeExpired(true)
    }, remaining)
    return () => clearTimeout(timer)
  }, [expiresAtParam, clientName])

  // Validate URL params first — no point making the user wait on auth state
  // for a malformed link.
  //
  // Without a `code` this page can do nothing except explain itself, so the
  // explanation is the whole product. The old copy said "return to the
  // application that sent you here", which for a ChatGPT or Claude connector
  // means deleting and re-adding the connector — the user has no way to know
  // that is what is being asked. Hit on 2026-08-30: a ChatGPT connector
  // re-registered, `/oauth/authorize` issued a correct 302 carrying both
  // params, and the browser still arrived here with no query string at all.
  // Nothing server-side was broken and nothing server-side could be fixed, so
  // the screen carries the cause and two ways back in instead of a dead end.
  //
  // The content is #982's; only the chrome moved to the raised card.
  if (!hasRequestParams) {
    const clientLabel = matchMcpClient(rawClientName)?.name || rawClientName || t('invalid.clientFallback')
    return <BrokenPairingCard variant="invalid" clientLabel={clientLabel} />
  }

  if (authLoading) {
    return <BrandedLoading />
  }

  const handleAction = async (action: 'approve' | 'deny') => {
    if (!user) return
    decisionInFlight.current = true
    setSubmitting(true)
    setError(null)

    // A desktop approval is held on the first-request screen before handing
    // back (see `HOLD_SECONDS`); the first-account tab opens from there.
    const holdsForPrompt = action === 'approve' && opensTabs

    // Capture the decision here, before the network call. This is the last
    // step of the MCP funnel the browser can see — everything after it happens
    // in agent-service, so a user who reaches this screen and backs out is
    // otherwise indistinguishable from one who never arrived. Deny is the
    // interesting half: `ai_client_connected` counts approvals already.
    //
    // The setup-step properties say why someone did or did not get the step:
    // `has_accounts` is null when the account check had not resolved by the
    // click, and `touch_device` means the step is never offered.
    // `held_for_prompt` means the approval waits on the first-request screen
    // instead of handing back at once. (`setup_tab_blocked` went with the tab's
    // move to Continue: it is no longer known when the decision is made.)
    trackEvent(EVENTS.MCP_CONSENT_DECIDED, {
      decision: action,
      client_name: clientName,
      setup_step_offered: offersSetupStep,
      has_accounts: hasAccounts,
      touch_device: !opensTabs,
      held_for_prompt: holdsForPrompt,
    })

    try {
      const idToken = await user.getIdToken()
      // Resolve agent service URL:
      // 1. NEXT_PUBLIC_AGENT_SERVICE_URL (explicit env var — used in dev,
      //    ngrok tunneling, or any non-default deployment)
      // 2. Origin-based mapping for the known production domains
      // 3. localhost fallback for local dev without env var
      const envAgentUrl = process.env.NEXT_PUBLIC_AGENT_SERVICE_URL
      const origin = window.location.origin
      let agentServiceUrl: string
      if (envAgentUrl) {
        agentServiceUrl = envAgentUrl
      } else if (origin.includes('localhost')) {
        agentServiceUrl = 'http://localhost:8081'
      } else if (origin.includes('dev.antwork.io')) {
        agentServiceUrl = 'https://api-dev.antwork.io'
      } else {
        agentServiceUrl = 'https://api.antwork.io'
      }

      const response = await fetch(`${agentServiceUrl}/oauth/callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          code,
          user_id: user.uid,
          action,
        }),
      })

      if (!response.ok) {
        // error-reporting: log-only — the body of a non-OK response may not be
        // JSON; the empty object feeds the message fallback below
        const data = await response.json().catch(() => ({}))
        const detail = data.detail

        // The one refusal with a recovery path: the 10-minute code TTL elapsed
        // while the user signed in. Replaying the same code only fails again, so
        // switch to the restart screen and count it as a product outcome — a
        // slow sign-in is not a line of our code, so it does not file an
        // $exception. Every other refusal still flows to the catch below.
        if (response.status === 400 && detail?.error === 'authorization_expired') {
          decisionInFlight.current = false
          if (!expiryTracked.current) {
            expiryTracked.current = true
            trackEvent(EVENTS.MCP_CONSENT_EXPIRED, { client_name: clientName, detected_by: 'callback' })
          }
          setCodeExpired(true)
          setSubmitting(false)
          return
        }

        throw new Error(typeof detail === 'string' ? detail : t('errorAuthFailed'))
      }

      const data = await response.json()
      if (data.redirect_uri) {
        redirected.current = true
        if (asksQuestions) {
          afterQuestionsRef.current = { uri: data.redirect_uri, hold: holdsForPrompt }
          setAfterQuestions(afterQuestionsRef.current)
          setSubmitting(false)
          return
        }
        if (holdsForPrompt) {
          heldRedirect.current = data.redirect_uri
          setPendingRedirect(data.redirect_uri)
          setSubmitting(false)
          return
        }
        window.location.href = data.redirect_uri
        // For non-http redirects (custom protocols, localhost callbacks),
        // the browser stays on this page after opening the external app.
        // Show a success state so the user knows it worked.
        setTimeout(() => {
          setAuthorized(true)
          setSubmitting(false)
        }, 1500)
      } else {
        throw new Error(t('errorNoRedirect'))
      }
    } catch (err) {
      decisionInFlight.current = false
      reportHandledError(err, 'oauth_consent_page.authorize');
      setError(err instanceof Error ? err.message : t('errorGeneric'))
      setSubmitting(false)
    }
  }

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(firstPrompt)
      activation.aiFirstPromptCopied(copyClientId, { surface: 'consent' })
      setPromptCopied(true)
      setTimeout(() => setPromptCopied(false), 2000)
    } catch {
      // error-reporting: log-only — the browser denied clipboard access. The
      // prompt text stays visible and selectable, so the user is not blocked
      // and there is no line of our code that would change in response.
    }
  }

  const handleSendLink = async (e: React.FormEvent) => {
    e.preventDefault()
    setSignInError(null)
    setSigningIn(true)
    try {
      authAnalytics.attempted('email')
      // Round-trip back to this exact consent URL once the link is redeemed.
      await sendSignInLink(signInEmail, { returnUrl: window.location.href })
      authAnalytics.magicLinkSent()
      setLinkSent(true)
    } catch (err) {
      // error-reporting: log-only — the Firebase auth code is parsed out below
      // and turned into a specific message; these are user-input outcomes
      // (unknown address, rate limit), not defects.
      authAnalytics.failed('email', classifyAuthFailure(err).reason)
      const message = err instanceof Error ? err.message : t('errorSendLink')
      const codeMatch = message.match(/\(auth\/([^)]+)\)/)
      if (codeMatch) {
        const firebaseCode = codeMatch[1]
        if (firebaseCode === 'too-many-requests') {
          setSignInError(t('errorTooMany'))
        } else if (firebaseCode === 'invalid-email') {
          setSignInError(t('errorInvalidEmail'))
        } else {
          setSignInError(message)
        }
      } else {
        setSignInError(message)
      }
    } finally {
      setSigningIn(false)
    }
  }

  const handleGoogleSignIn = async () => {
    setSignInError(null)
    setSigningIn(true)
    try {
      authAnalytics.attempted('google')
      await signInWithGoogle()
      authAnalytics.completed('google')
    } catch (err) {
      // error-reporting: log-only — an aborted request is the user navigating
      // away
      authAnalytics.failed('google', classifyAuthFailure(err).reason)
      const message = err instanceof Error ? err.message : t('errorSignIn')
      // popup-closed-by-user is a normal abort — don't surface as an error.
      if (!message.includes('popup-closed-by-user') && !message.includes('cancelled-popup-request')) {
        setSignInError(message)
      }
    } finally {
      setSigningIn(false)
    }
  }

  // Signs the current user out without leaving /oauth/consent. The page then
  // re-renders into the inline sign-in form with the OAuth code/clientId
  // still in the URL, so the user can pick a different Antwork account and
  // continue the same consent flow.
  const handleSwitchAccount = async () => {
    if (switching) return
    setSwitching(true)
    setError(null)
    try {
      await logout()
      setSignInEmail('')
      setLinkSent(false)
      setSignInError(null)
    } catch (err) {
      reportHandledError(err, 'oauth_consent_page.switch_account')
      setError(err instanceof Error ? err.message : t('errorSwitch'))
    } finally {
      setSwitching(false)
    }
  }

  const clientLabel = matchMcpClient(rawClientName)?.name || clientName

  if (codeExpired) {
    return <BrokenPairingCard variant="expired" clientLabel={clientLabel} />
  }

  if (authorized) {
    return (
      <div className="min-h-screen bg-paper flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[520px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)]">
          <div className="px-9 pt-11 pb-8 text-center space-y-4">
            <div className="flex justify-center">
              <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center">
                <Check className="w-[22px] h-[22px] text-ok" strokeWidth={2.5} />
              </div>
            </div>
            <div className="space-y-2">
              <p className={EYEBROW}>{t('authorizedEyebrow')}</p>
              <h1 className="font-ibm-plex text-[30px] leading-[33px] font-bold text-ink">
                {t('authorizedTitle')}
              </h1>
            </div>
            <p className="text-[14.5px] leading-[22px] text-ink-soft">
              {t.rich('authorizedBody', {
                client: clientName,
                name: (chunks) => <span className="font-semibold text-ink">{chunks}</span>,
              })}
            </p>
          </div>

          <div className="px-9 pb-9">
            <div className={`text-left bg-band border ${BORDER_STRONG} rounded-[4px] px-4 py-3.5`}>
              <p className={`${EYEBROW} mb-2`}>{t('firstPromptLabel')}</p>
              <div className="flex items-start gap-3">
                <p className="flex-1 font-mono text-[12.5px] leading-[19px] text-ink">
                  &ldquo;{firstPrompt}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className={`flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 bg-paper border ${BORDER_STRONG} rounded-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted hover:border-ink hover:text-ink transition-colors`}
                >
                  {promptCopied ? (
                    <>
                      <Check className="w-3 h-3 text-ok" strokeWidth={2.5} />
                      {t('copiedPrompt')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      {t('copyPrompt')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  if (afterQuestions) {
    return (
      <div className="min-h-screen bg-band flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[520px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
          <div className="px-5 sm:px-9 pt-9 pb-6 space-y-2">
            <p className={`${EYEBROW} flex items-center gap-1.5`}>
              <Check className="w-3.5 h-3.5 text-ok" strokeWidth={2.5} aria-hidden />
              {t('authorizedEyebrow')}
            </p>
            <h1 className="font-ibm-plex text-[25px] sm:text-[28px] leading-[1.15] font-bold text-ink">
              {t('questionsTitle')}
            </h1>
            <p className="text-[14px] leading-[21px] text-ink-soft">{t('questionsBody')}</p>
          </div>
          <div className="px-5 sm:px-9 pb-6 space-y-5">
            {asksSource && (
              <FoundViaSelect
                value={foundVia}
                other={foundViaOther}
                onChange={setFoundVia}
                onOtherChange={setFoundViaOther}
                labelClassName={`${EYEBROW} block`}
                fieldClassName={QUESTION_FIELD}
              />
            )}
            <ActiveSocialsPicker
              value={activeSocials}
              other={activeSocialsOther}
              onChange={setActiveSocials}
              onOtherChange={setActiveSocialsOther}
              labelClassName={`${EYEBROW} block`}
              fieldClassName={QUESTION_FIELD}
            />
          </div>
          <div className={`px-5 sm:px-9 py-5 border-t ${BORDER_STRONG} bg-band`}>
            <button
              type="button"
              onClick={() => finishQuestions(true)}
              disabled={!questionsAnswered}
              className={raisedButtonClass('primary', 'md', 'w-full justify-center disabled:opacity-50')}
            >
              {t('questionsContinue', { client: clientLabel })}
              <ArrowRight className="w-[15px] h-[15px]" />
            </button>
          </div>
        </div>
      </div>
    )
  }

  if (pendingRedirect) {
    return (
      <div className="min-h-screen bg-band flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[520px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
          <div className="px-5 sm:px-9 pt-9 pb-6 text-center space-y-4">
            <div className="flex justify-center">
              <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center">
                <Check className="w-[22px] h-[22px] text-ok" strokeWidth={2.5} />
              </div>
            </div>
            <div className="space-y-2">
              <p className={EYEBROW}>{t('authorizedEyebrow')}</p>
              <h1 className="font-ibm-plex text-[25px] sm:text-[28px] leading-[1.15] font-bold text-ink">
                {t('held.title', { client: clientLabel })}
              </h1>
            </div>
          </div>

          <div className="px-5 sm:px-9 pb-7">
            <div className={`text-left bg-band border ${BORDER_STRONG} rounded-[4px] px-4 py-3.5`}>
              <p className={`${EYEBROW} mb-2`}>{t('firstPromptLabel')}</p>
              <div className="flex items-start gap-3">
                <p className="flex-1 font-mono text-[12.5px] leading-[19px] text-ink select-all">
                  &ldquo;{firstPrompt}&rdquo;
                </p>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className={`flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 bg-paper border ${BORDER_STRONG} rounded-[3px] font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted hover:border-ink hover:text-ink transition-colors`}
                >
                  {promptCopied ? (
                    <>
                      <Check className="w-3 h-3 text-ok" strokeWidth={2.5} />
                      {t('copiedPrompt')}
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      {t('copyPrompt')}
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <div className={`flex flex-col gap-3 px-5 sm:px-9 pt-[18px] pb-5 bg-band border-t-[1.5px] ${BORDER_STRONG}`}>
            <button
              type="button"
              onClick={() => continueToClient('click')}
              disabled={continuing}
              className={raisedButtonClass('primary', 'md', 'w-full justify-center')}
            >
              {continuing ? (
                <>
                  <Loader2 className="w-[15px] h-[15px] animate-spin" />
                  {t('held.continuing', { client: clientLabel })}
                </>
              ) : (
                <>
                  {t('held.continue', { client: clientLabel })}
                  <ArrowRight className="w-[15px] h-[15px]" />
                </>
              )}
            </button>
            {!continuing && (
              <div className="flex flex-col gap-2">
                <div className="h-[3px] bg-rule rounded-full overflow-hidden" aria-hidden>
                  <div
                    className="h-full bg-flame transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
                    style={{ width: `${(Math.max(secondsLeft, 0) / HOLD_SECONDS) * 100}%` }}
                  />
                </div>
                <p className="text-center font-mono text-[10px] uppercase tracking-[0.09em] text-ink-muted">
                  {t('held.countdown', { seconds: Math.max(secondsLeft, 0) })}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  }

  // The three-step strip says up front that connecting an account is part of
  // setup. Shown to anyone signing in, and to a signed-in account with nothing
  // connected; an account that already posts somewhere has no step 3.
  const showSteps = isAuthenticated ? offersSetupStep : opensTabs
  const stepIndex = isAuthenticated ? 1 : 0

  return (
    <div className="min-h-screen bg-band flex flex-col items-center justify-center px-4 py-6 sm:py-12">
      <div className="w-full max-w-[520px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden">
        {showSteps && (
          <div className={`flex items-center gap-2.5 px-5 sm:px-7 py-3 bg-band border-b ${BORDER_STRONG}`}>
            {[t('steps.account'), t('steps.allow', { client: clientLabel }), t('steps.pick')].map((label, i) => {
              const state = i < stepIndex ? 'done' : i === stepIndex ? 'active' : 'todo'
              return (
                <div key={label} className={`flex items-center gap-2.5 ${i < 2 ? 'flex-1' : ''}`}>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`w-[18px] h-[18px] rounded-full flex items-center justify-center ${
                        state === 'done' ? 'bg-ok' : state === 'active' ? 'bg-flame' : `bg-paper border ${BORDER_STRONG}`
                      }`}
                    >
                      {state === 'done' ? (
                        <Check className="w-[11px] h-[11px] text-white" strokeWidth={3} />
                      ) : (
                        <span className={`font-mono text-[10px] font-bold ${state === 'active' ? 'text-white' : LABEL}`}>
                          {i + 1}
                        </span>
                      )}
                    </span>
                    {/* Only the current step is named on a phone. */}
                    <span
                      className={`font-mono text-[10px] font-semibold uppercase tracking-[0.1em] ${
                        state === 'active' ? 'text-ink' : `${LABEL} hidden sm:inline`
                      }`}
                    >
                      {label}
                    </span>
                  </span>
                  {i < 2 && <span className={`flex-1 h-px ${state === 'done' ? 'bg-ok' : 'bg-rule-strong'}`} />}
                </div>
              )
            })}
          </div>
        )}

        {/* Head: the pairing lockup, then who is asking for what */}
        <div className="flex flex-col items-center gap-4 px-5 sm:px-9 pt-7 pb-5">
          <div className="flex items-center gap-[13px]">
            <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center">
              <Image src="/logo.svg" alt="Antwork" width={24} height={24} priority />
            </div>
            <div className="flex items-center gap-1" aria-hidden>
              {[0, 1, 2, 3].map((d) => (
                <span key={d} className="w-[3px] h-[3px] rounded-full bg-flame" />
              ))}
            </div>
            <div className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center overflow-hidden">
              {showClientLogo ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={clientLogoUrl}
                  alt={clientName}
                  width={24}
                  height={24}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="w-6 h-6 object-contain"
                />
              ) : (
                <span className="font-ibm-plex text-[20px] font-bold text-ink">{clientInitial}</span>
              )}
            </div>
          </div>

          <div className="w-full flex flex-col items-center gap-2">
            <p className={EYEBROW}>
              {!isAuthenticated
                ? opensTabs
                  ? t('stepEyebrowSignIn')
                  : t('eyebrow')
                : offersSetupStep
                  ? t('stepEyebrowAllow')
                  : t('eyebrow')}
            </p>
            <h1 className="w-full font-ibm-plex text-[25px] sm:text-[30px] leading-[1.1] font-bold text-ink text-center">
              {isAuthenticated ? t('titleAllow', { client: clientLabel }) : t('titleSignIn', { client: clientLabel })}
            </h1>
            <p className="w-full text-[14px] sm:text-[14.5px] leading-[1.55] text-ink-soft text-center">
              {!isAuthenticated
                ? t('subtitleSignIn')
                : offersSetupStep
                  ? t('subtitleNew', { client: clientLabel })
                  : needsFirstAccount
                    ? t('subtitleNoAccounts', { client: clientLabel })
                    : t('subtitleExisting', { client: clientLabel })}
            </p>
          </div>
        </div>

        {/* Permissions, as a plain list: what the connector can do, not a
            choice. As bordered tiles with an icon box they read as checkboxes
            and drew dead clicks (#2922); the scopes are fixed
            by the connector, so nothing here is selectable. Publish keeps its
            accent and tag: it is the one that leaves the building. */}
        <div className="px-5 sm:px-9 pb-5">
          <div className="flex items-center justify-between pb-2.5">
            <p className={EYEBROW}>{t('permissionsHead', { client: clientLabel })}</p>
            <p className="font-mono text-[10px] uppercase tracking-[0.09em] text-ink-muted">
              {t('permissionsCount', { count: scopes.length })}
            </p>
          </div>
          <ul className="space-y-2.5">
            {scopes.map((s) => {
              const info = SCOPE_INFO[s]
              const Icon = info?.icon ?? Shield
              const isOutward = s === OUTWARD_FACING_SCOPE
              return (
                <li
                  key={s}
                  title={`scope:${s}`}
                  className={`flex items-start gap-2.5 cursor-default ${isOutward ? 'border-l-2 border-flame pl-2.5' : ''}`}
                >
                  <Icon aria-hidden className="flex-shrink-0 mt-[3px] w-[13px] h-[13px] text-flame" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-baseline gap-x-[7px] flex-wrap">
                      <p className="text-[13.5px] font-medium text-ink">
                        {info ? t(`scopes.${info.key}.label`) : s}
                        <span className="font-normal text-ink-soft">
                          {' · '}
                          {info ? t(`scopes.${info.key}.short`) : t('scopes.unknown.description')}
                        </span>
                      </p>
                      {isOutward && (
                        <span className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.1em] text-flame">
                          {t('goesPublic')}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>

        {isAuthenticated && user ? (
          <>
            <div className="px-5 sm:px-9 pb-4">
              <div className={`flex items-center gap-2.5 bg-band border ${BORDER_STRONG} rounded-[4px] px-3 py-[9px]`}>
                <div className="w-7 h-7 flex-shrink-0 bg-flame-tint border border-flame rounded-[3px] flex items-center justify-center">
                  <span className="font-ibm-plex text-[13px] font-bold text-flame">
                    {(user.displayName || user.email || '?')[0].toUpperCase()}
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-[#8C857D]">
                    {t('signedInAs')}
                  </p>
                  <p className="font-mono text-[12px] text-ink truncate">{user.email || user.displayName || t('userFallback')}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  disabled={switching || submitting}
                  className="text-[12.5px] font-semibold text-flame hover:text-ink transition-colors disabled:opacity-50"
                >
                  {switching ? t('switching') : t('switchAccount')}
                </button>
              </div>
            </div>

            {offersSetupStep && (
              <div className="px-5 sm:px-9 pb-[22px]">
                <div className={`flex items-center gap-3 bg-band border ${BORDER_STRONG} rounded-[4px] px-3.5 py-3`}>
                  <div className="flex items-center -space-x-1.5 shrink-0" aria-hidden>
                    {['/instagram-logo.png', '/facebook-logo.svg', '/linkedin-logo.svg', '/tiktok-logo.svg'].map((src) => (
                      <span
                        key={src}
                        className={`w-6 h-6 rounded-full bg-paper border ${BORDER_STRONG} flex items-center justify-center`}
                      >
                        <Image src={src} alt="" width={13} height={13} className="w-[13px] h-[13px] object-contain" />
                      </span>
                    ))}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-[9px] font-semibold uppercase tracking-[0.1em] text-[#8C857D]">
                      {t('nextLabel')}
                    </p>
                    <p className="text-[12.5px] leading-[1.45] text-ink">
                      {/* A Free/Pro/Business user is told their tier's limit; the
                          per-account wording ("first N free") is for the
                          users still on that model. */}
                      {subscription?.plans
                        ? subscription.plans.accountLimit === null
                          ? t('nextBodyIncluded', { client: clientLabel })
                          : t('nextBodyPlans', { client: clientLabel, limit: subscription.plans.accountLimit })
                        : allowance === null
                          ? t('nextBodyIncluded', { client: clientLabel })
                          : t('nextBody', { client: clientLabel, free: allowance })}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="px-5 sm:px-9 pb-4">
                <div className="px-3 py-2 border border-[#F5C2C2] bg-[#FDF2F2] rounded-[3px] text-[12.5px] text-danger">
                  {error}
                </div>
              </div>
            )}

            <div className={`flex items-center gap-3 px-5 sm:px-9 pt-[18px] pb-5 bg-band border-t-[1.5px] ${BORDER_STRONG}`}>
              <button
                onClick={() => handleAction('deny')}
                disabled={submitting}
                className={raisedButtonClass('neutral', 'md', 'w-[110px] sm:w-[140px] justify-center')}
              >
                {t('deny')}
              </button>
              <button
                onClick={() => handleAction('approve')}
                disabled={submitting}
                className={raisedButtonClass('primary', 'md', 'flex-1 justify-center')}
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-[15px] h-[15px] animate-spin" />
                    {t('authorizing')}
                  </>
                ) : (
                  <>
                    {t('allow', { client: clientLabel })}
                    <ArrowRight className="w-[15px] h-[15px]" />
                  </>
                )}
              </button>
            </div>
          </>
        ) : (
          <div className={`flex flex-col gap-3 px-5 sm:px-9 pt-5 pb-6 bg-band border-t-[1.5px] ${BORDER_STRONG}`}>
            {/* Google first: it is one click. */}
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={signingIn}
              className={raisedButtonClass('neutral', 'md', 'w-full justify-center gap-2.5')}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden>
                <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
              </svg>
              {t('continueWithGoogle')}
            </button>

            <div className="flex items-center gap-3">
              <span className="flex-1 h-px bg-rule-strong" />
              <span className={EYEBROW}>{t('or')}</span>
              <span className="flex-1 h-px bg-rule-strong" />
            </div>

            {linkSent ? (
              <div className="flex flex-col items-center gap-3 text-center px-4 py-5 bg-paper border border-[#BBE3C9] rounded-[4px]">
                <Check className="w-6 h-6 text-ok" strokeWidth={2.5} />
                <div className="space-y-1">
                  <p className="text-[13.5px] font-semibold text-ink">{t('checkInbox')}</p>
                  <p className="text-[12.5px] leading-[19px] text-ink-soft">
                    {t.rich('checkInboxBody', {
                      email: signInEmail,
                      name: (chunks) => <span className="font-semibold text-ink">{chunks}</span>,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => { setLinkSent(false); setSignInEmail('') }}
                  className="text-[12px] font-semibold text-flame hover:text-ink transition-colors"
                >
                  {t('useDifferentEmail')}
                </button>
              </div>
            ) : (
              <form onSubmit={handleSendLink} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder={t('emailPlaceholder')}
                  value={signInEmail}
                  onChange={(e) => setSignInEmail(e.target.value)}
                  disabled={signingIn}
                  className={`w-full sm:flex-1 min-w-0 h-11 shrink-0 px-3 bg-paper border-[1.5px] ${BORDER_STRONG} rounded-[4px] text-[14px] text-ink placeholder:text-ink-faint focus:outline-none focus:border-ink transition-colors disabled:opacity-50`}
                />
                <button
                  type="submit"
                  disabled={signingIn || !signInEmail}
                  className={raisedButtonClass('primary', 'md', 'justify-center whitespace-nowrap')}
                >
                  {signingIn ? (
                    <>
                      <Loader2 className="w-[15px] h-[15px] animate-spin" />
                      {t('sendingLink')}
                    </>
                  ) : (
                    <>
                      <Mail className="w-[15px] h-[15px]" strokeWidth={2.5} />
                      {t('sendLink')}
                    </>
                  )}
                </button>
              </form>
            )}

            {signInError && (
              <div className="px-3 py-2 border border-[#F5C2C2] bg-[#FDF2F2] rounded-[3px] text-[12.5px] text-danger">
                {signInError}
              </div>
            )}

            <p className="flex items-center justify-center gap-2 pt-1 text-center text-[12.5px] text-ink-muted">
              <Gift className="w-[13px] h-[13px] text-ok shrink-0" aria-hidden />
              {t('freeNote', { trial: PLANS.trialDays })}
            </p>
            <p className="text-center text-[11.5px] leading-[1.5] text-ink-muted">
              {t('productEmailsNote')}
            </p>
          </div>
        )}
      </div>

      {/* Trust line */}
      <div className="w-full max-w-[520px] mt-6 flex flex-col items-center gap-[7px]">
        <div className="flex items-center gap-[9px]">
          <Lock className={`w-[11px] h-[11px] ${LABEL}`} aria-hidden />
          <p className={`font-mono text-[10px] uppercase tracking-[0.09em] ${LABEL}`}>
            {t('trustMeta')}
          </p>
        </div>
        <p className="text-center text-[12.5px] text-ink-muted">{t('trustCopy')}</p>
      </div>
    </div>
  )
}
