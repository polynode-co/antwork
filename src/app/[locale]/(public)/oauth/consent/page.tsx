'use client'

import React, { useEffect, useRef, useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { Link } from '@/i18n/routing'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { matchMcpClient } from '@/lib/mcp-install'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { Check, X, Eye, Pencil, Send, ImageIcon, Lock, Shield, Mail, Loader2, Copy, Unlink, ArrowRight } from 'lucide-react'

interface ScopeInfo {
  label: string
  description: string
  icon: React.ComponentType<{ className?: string }>
}

const SCOPE_LABELS: Record<string, ScopeInfo> = {
  read: { label: 'Read', description: 'View your posts, accounts, and analytics', icon: Eye },
  write: { label: 'Write', description: 'Create and edit posts and drafts', icon: Pencil },
  publish: { label: 'Publish', description: 'Publish and schedule posts', icon: Send },
  media: { label: 'Media', description: 'Upload and manage media files', icon: ImageIcon },
}

export default function OAuthConsentPage() {
  const t = useTranslations('oauthConsent')
  const searchParams = useSearchParams()
  const { user, loading: authLoading, sendSignInLink, signInWithGoogle, logout } = useAuth()
  const [submitting, setSubmitting] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [switching, setSwitching] = useState(false)
  const [promptCopied, setPromptCopied] = useState(false)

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

  // Both are required to render a real request; see the invalid-link screen
  // below and the `had_params` property on `mcp_consent_viewed`.
  const hasRequestParams = Boolean(code && clientId)

  const scopes = scope.split(' ').filter(Boolean)
  const clientInitial = (clientName || '?')[0].toUpperCase()
  // Server-side sanitizes logo_uri to https only, but re-validate here so a
  // tampered URL (e.g. javascript:, data:) can't reach the <img> src.
  const remoteLogoUrl = clientLogoParam.startsWith('https://') ? clientLogoParam : ''
  // Fallback: many MCP hosts (Claude.ai, Claude Code, ChatGPT…) don't send a
  // `logo_uri` on DCR, so we look up a bundled asset by client name.
  const localLogoUrl = !remoteLogoUrl ? matchMcpClient(clientName)?.logo ?? '' : ''
  const clientLogoUrl = remoteLogoUrl || localLogoUrl
  const [logoFailed, setLogoFailed] = useState(false)
  const showClientLogo = Boolean(clientLogoUrl) && !logoFailed

  // Magic-link, Google, and GitHub sign-ins all yield verified identities, so
  // any signed-in user is ready to authorize.
  const isAuthenticated = Boolean(user)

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
  if (!hasRequestParams) {
    const clientLabel = matchMcpClient(rawClientName)?.name || rawClientName || t('invalid.clientFallback')
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-[460px]">
          <div className="relative bg-[#FAF7F1] border border-[#E5E2DC] overflow-hidden">
            <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF6D1F] to-transparent" />

            <div className="px-8 pt-10 pb-7 text-center">
              {/* The authorization card's handshake, broken: same two marks,
                  same dotted run, with the link missing from the middle. */}
              <div className="flex items-center justify-center gap-5 mb-7">
                <div className="relative">
                  <span className="absolute -inset-2 rounded-full bg-[#FF6D1F]/8" />
                  <div className="relative w-14 h-14 bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
                    <Image src="/logo.svg" alt="Antwork" width={28} height={28} priority />
                  </div>
                </div>

                <div className="flex items-center gap-1.5" aria-hidden>
                  <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/40" />
                  <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/70" />
                  <Unlink className="w-4 h-4 text-[#C9C4B8]" strokeWidth={2} />
                  <span className="w-1 h-1 rounded-full bg-[#D5D0C5]" />
                  <span className="w-1 h-1 rounded-full bg-[#D5D0C5]" />
                </div>

                <div className="relative">
                  <span className="absolute -inset-2 rounded-full bg-[#1A1A1A]/5" />
                  <div className="relative w-14 h-14 bg-[#FDFCF9] border border-dashed border-[#D5D0C5] flex items-center justify-center text-[22px] font-semibold text-[#B5B0A5]">
                    ?
                  </div>
                </div>
              </div>

              <p className="font-sans text-[10px] font-bold tracking-[0.28em] uppercase text-[#FF6D1F] mb-2">
                {t('invalid.eyebrow')}
              </p>
              <h1 className="text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-tight">
                {t('invalid.title')}
              </h1>
              <p className="font-sans text-[13.5px] text-[#555555] mt-3 leading-relaxed max-w-[360px] mx-auto">
                {t('invalid.body')}
              </p>
            </div>

            <div className="px-8 pb-7">
              <div className="text-left border border-[#E5E2DC] bg-[#FDFCF9] px-4 py-3">
                <p className="font-sans text-[10px] font-bold tracking-[0.2em] uppercase text-[#999999] mb-1.5">
                  {t('invalid.causeLabel')}
                </p>
                <p className="text-[12.5px] text-[#555555] leading-relaxed">
                  {t('invalid.cause', { client: clientLabel })}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-[1fr_1.4fr] gap-3 p-6 border-t border-[#E5E2DC] bg-[#FDFCF9]">
              <Link
                href="/home"
                className="flex items-center justify-center gap-2 h-11 border border-[#E5E2DC] text-[#777777] font-sans text-[12.5px] font-semibold tracking-[0.12em] uppercase hover:text-[#1A1A1A] hover:border-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
              >
                {t('invalid.ctaApp')}
              </Link>
              <Link
                href="/automate"
                className="flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12.5px] font-bold tracking-[0.12em] uppercase hover:bg-[#FF6D1F] transition-colors"
              >
                {t('invalid.ctaSetup')}
                <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.5} />
              </Link>
            </div>
          </div>

          <p className="text-center text-[12px] text-[#777777] mt-5">
            <Link href="/docs/mcp" className="text-[#FF6D1F] font-semibold hover:underline">
              {t('invalid.docsLink')} →
            </Link>
          </p>
        </div>
      </div>
    )
  }

  if (authLoading) {
    return <BrandedLoading />
  }

  const handleAction = async (action: 'approve' | 'deny') => {
    if (!user) return
    setSubmitting(true)
    setError(null)

    // Capture the decision here, before the network call. This is the last
    // step of the MCP funnel the browser can see — everything after it happens
    // in agent-service, so a user who reaches this screen and backs out is
    // otherwise indistinguishable from one who never arrived. Deny is the
    // interesting half: `ai_client_connected` counts approvals already.
    trackEvent(EVENTS.MCP_CONSENT_DECIDED, {
      decision: action,
      client_name: clientName,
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
        throw new Error(data.detail || 'Authorization failed')
      }

      const data = await response.json()
      if (data.redirect_uri) {
        window.location.href = data.redirect_uri
        // For non-http redirects (custom protocols, localhost callbacks),
        // the browser stays on this page after opening the external app.
        // Show a success state so the user knows it worked.
        setTimeout(() => {
          setAuthorized(true)
          setSubmitting(false)
        }, 1500)
      } else {
        throw new Error('No redirect URI received')
      }
    } catch (err) {
      reportHandledError(err, 'oauth_consent_page.authorize');
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(t('firstPromptExample'))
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
      // Round-trip back to this exact consent URL once the link is redeemed.
      await sendSignInLink(signInEmail, { returnUrl: window.location.href })
      setLinkSent(true)
    } catch (err) {
      // error-reporting: log-only — the Firebase auth code is parsed out below
      // and turned into a specific message; these are user-input outcomes
      // (unknown address, rate limit), not defects.
      const message = err instanceof Error ? err.message : 'Could not send sign-in link'
      const codeMatch = message.match(/\(auth\/([^)]+)\)/)
      if (codeMatch) {
        const firebaseCode = codeMatch[1]
        if (firebaseCode === 'too-many-requests') {
          setSignInError('Too many attempts. Try again in a moment.')
        } else if (firebaseCode === 'invalid-email') {
          setSignInError('Please enter a valid email address.')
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
      await signInWithGoogle()
    } catch (err) {
      // error-reporting: log-only — an aborted request is the user navigating
      // away
      const message = err instanceof Error ? err.message : 'Sign in failed'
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
      setError(err instanceof Error ? err.message : 'Could not switch account')
    } finally {
      setSwitching(false)
    }
  }

  if (authorized) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center px-4">
        <div className="w-full max-w-md">
          <div className="relative bg-[#FAF7F1] border border-[#E5E2DC] overflow-hidden">
            <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#22C55E] to-transparent" />
            <div className="px-10 py-14 text-center space-y-5">
              <div className="flex justify-center">
                <div className="relative">
                  <span className="absolute inset-0 rounded-full bg-[#22C55E]/15 animate-ping" />
                  <div className="relative w-14 h-14 rounded-full bg-[#22C55E]/10 flex items-center justify-center">
                    <Check className="w-7 h-7 text-[#16A34A]" strokeWidth={2.5} />
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                <p className="font-sans text-[10px] font-bold tracking-[0.28em] uppercase text-[#22C55E]">
                  Authorized
                </p>
                <h1 className="text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                  Connection live.
                </h1>
              </div>
              <p className="text-sm text-[#555555] max-w-sm mx-auto leading-relaxed">
                <span className="font-medium text-[#1A1A1A]">{clientName}</span> can now talk to your
                Antwork workspace. You can close this tab and head back to the app.
              </p>
              <div className="text-left border border-[#E5E2DC] bg-[#FDFCF9] px-4 py-3">
                <p className="font-sans text-[10px] font-bold tracking-[0.2em] uppercase text-[#999999] mb-1.5">
                  {t('firstPromptLabel')}
                </p>
                <div className="flex items-center gap-2">
                  <p className="flex-1 text-[13px] text-[#1A1A1A] font-mono leading-snug">
                    &ldquo;{t('firstPromptExample')}&rdquo;
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="flex-shrink-0 flex items-center gap-1.5 h-7 px-2.5 border border-[#E5E2DC] text-[#555555] font-sans text-[10.5px] font-semibold tracking-[0.08em] uppercase hover:text-[#1A1A1A] hover:border-[#1A1A1A] transition-colors"
                  >
                    {promptCopied ? (
                      <>
                        <Check className="w-3 h-3 text-[#16A34A]" strokeWidth={2.5} />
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
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-[460px]">
        {/* Card */}
        <div className="relative bg-[#FAF7F1] border border-[#E5E2DC] overflow-hidden">
          {/* Accent strip */}
          <span className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#FF6D1F] to-transparent" />

          {/* Header: handshake illustration */}
          <div className="px-8 pt-10 pb-7 text-center">
            <div className="flex items-center justify-center gap-5 mb-7">
              {/* Antwork mark */}
              <div className="relative">
                <span className="absolute -inset-2 rounded-full bg-[#FF6D1F]/8" />
                <div className="relative w-14 h-14 bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center">
                  <Image src="/logo.svg" alt="Antwork" width={28} height={28} priority />
                </div>
              </div>

              {/* Dotted connection */}
              <div className="flex items-center gap-1.5" aria-hidden>
                <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/40" />
                <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/70" />
                <span className="w-1 h-1 rounded-full bg-[#FF6D1F]" />
                <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/70" />
                <span className="w-1 h-1 rounded-full bg-[#FF6D1F]/40" />
              </div>

              {/* Client avatar */}
              <div className="relative">
                <span className="absolute -inset-2 rounded-full bg-[#1A1A1A]/5" />
                {showClientLogo ? (
                  <div className="relative w-14 h-14 bg-[#FDFCF9] border border-[#E5E2DC] flex items-center justify-center overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={clientLogoUrl}
                      alt={clientName}
                      width={56}
                      height={56}
                      referrerPolicy="no-referrer"
                      onError={() => setLogoFailed(true)}
                      className="w-9 h-9 object-contain"
                    />
                  </div>
                ) : (
                  <div className="relative w-14 h-14 bg-[#1A1A1A] text-[#FDFCF9] flex items-center justify-center text-[22px] font-semibold">
                    {clientInitial}
                  </div>
                )}
              </div>
            </div>

            <p className="font-sans text-[10px] font-bold tracking-[0.28em] uppercase text-[#FF6D1F] mb-2">
              Authorization request
            </p>
            <h1 className="text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-tight">
              Authorize <span>{clientName}</span>
            </h1>
            <p className="font-sans text-[13.5px] text-[#555555] mt-3 leading-relaxed max-w-[360px] mx-auto">
              This application is asking to act on behalf of your Antwork workspace.
            </p>
          </div>

          {/* Scopes */}
          <div className="px-8 pb-2">
            <div className="flex items-center gap-2 mb-3">
              <span className="w-5 h-px bg-[#E5E2DC]" />
              <p className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#777777]">
                Permissions
              </p>
              <span className="flex-1 h-px bg-[#E5E2DC]" />
              <span className="font-sans text-[10px] font-bold tracking-[0.15em] text-[#999999]">
                {scopes.length}
              </span>
            </div>

            <ul className="divide-y divide-[#E5E2DC]/60">
              {scopes.map((s) => {
                const info = SCOPE_LABELS[s]
                const Icon = info?.icon ?? Shield
                return (
                  <li key={s} className="flex items-start gap-3.5 py-3">
                    <span className="flex-shrink-0 w-8 h-8 mt-0.5 flex items-center justify-center bg-[#FFF7F2] border border-[#F7D6C1]">
                      <Icon className="w-[15px] h-[15px] text-[#FF6D1F]" />
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline gap-2">
                        <p className="text-[13.5px] font-semibold text-[#1A1A1A]">{info?.label || s}</p>
                        <span className="font-mono text-[10px] text-[#999999]">scope:{s}</span>
                      </div>
                      <p className="text-[12px] text-[#777777] mt-0.5 leading-snug">
                        {info?.description || 'Custom scope requested by the application.'}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          {isAuthenticated && user ? (
            <>
              {/* User identity */}
              <div className="px-8 pt-5 pb-7">
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <p className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#777777]">
                    Authorizing as
                  </p>
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    disabled={switching || submitting}
                    className="font-sans text-[11px] font-semibold text-[#FF6D1F] hover:text-[#1A1A1A] transition-colors disabled:opacity-50"
                  >
                    {switching ? 'Switching…' : 'Switch account →'}
                  </button>
                </div>
                <div className="flex items-center gap-3 p-3 bg-[#FDFCF9] border border-[#E5E2DC]">
                  <div className="w-9 h-9 flex-shrink-0 bg-[#FF6D1F]/15 border border-[#FF6D1F]/30 flex items-center justify-center">
                    <span className="text-[15px] font-semibold text-[#FF6D1F]">
                      {(user.displayName || user.email || '?')[0].toUpperCase()}
                    </span>
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[13px] font-semibold text-[#1A1A1A] truncate">
                      {user.displayName || 'User'}
                    </p>
                    <p className="font-mono text-[11px] text-[#777777] truncate">{user.email}</p>
                  </div>
                  <Lock className="w-3.5 h-3.5 text-[#999999] flex-shrink-0" aria-hidden />
                </div>
              </div>

              {/* Error */}
              {error && (
                <div className="px-8 pb-4">
                  <div className="px-3 py-2 border border-[#F5C2C2] bg-[#FDF2F2] text-[12px] text-[#B91C1C]">
                    {error}
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="grid grid-cols-[1fr_1.4fr] gap-3 p-6 border-t border-[#E5E2DC] bg-[#FDFCF9]">
                <button
                  onClick={() => handleAction('deny')}
                  disabled={submitting}
                  className="flex items-center justify-center gap-2 h-11 border border-[#E5E2DC] text-[#777777] font-sans text-[12.5px] font-semibold tracking-[0.12em] uppercase hover:text-[#1A1A1A] hover:border-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.5} />
                  Deny
                </button>
                <button
                  onClick={() => handleAction('approve')}
                  disabled={submitting}
                  className="group flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12.5px] font-bold tracking-[0.12em] uppercase hover:bg-[#FF6D1F] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {submitting ? (
                    <>
                      <span className="w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                      Authorizing
                    </>
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                      Authorize
                    </>
                  )}
                </button>
              </div>
            </>
          ) : (
            <div className="px-8 pt-5 pb-7 border-t border-[#E5E2DC] mt-2">
              <p className="font-sans text-[10px] font-bold tracking-[0.25em] uppercase text-[#777777] mb-3">
                Sign in to continue
              </p>

              {linkSent ? (
                <div className="flex flex-col items-center gap-3 text-center px-3 py-5 border border-[#BBE3C9] bg-[#F1F8F4]">
                  <Check className="w-6 h-6 text-[#16A34A]" strokeWidth={2.5} />
                  <div className="space-y-1">
                    <p className="font-sans text-[13px] font-semibold text-[#1A1A1A]">Check your inbox</p>
                    <p className="font-sans text-[12px] text-[#555555] leading-[1.5]">
                      We sent a sign-in link to <strong className="text-[#1A1A1A]">{signInEmail}</strong>. Open it in this browser to return here and authorize.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setLinkSent(false); setSignInEmail('') }}
                    className="font-sans text-[11.5px] text-[#FF6D1F] font-semibold hover:underline"
                  >
                    Use a different email
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSendLink} className="space-y-3">
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    placeholder="Email"
                    value={signInEmail}
                    onChange={(e) => setSignInEmail(e.target.value)}
                    disabled={signingIn}
                    className="w-full h-11 px-3 bg-[#FDFCF9] border border-[#E5E2DC] text-[14px] text-[#1A1A1A] font-sans placeholder:text-[#999999] focus:outline-none focus:border-[#1A1A1A] transition-colors disabled:opacity-50"
                  />

                  {signInError && (
                    <div className="px-3 py-2 border border-[#F5C2C2] bg-[#FDF2F2] text-[12px] text-[#B91C1C]">
                      {signInError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={signingIn || !signInEmail}
                    className="w-full flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[12.5px] font-bold tracking-[0.12em] uppercase hover:bg-[#FF6D1F] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {signingIn ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Sending link
                      </>
                    ) : (
                      <>
                        <Mail className="w-3.5 h-3.5" strokeWidth={2.5} />
                        Email me a sign-in link
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="flex items-center gap-3 my-4">
                <span className="flex-1 h-px bg-[#E5E2DC]" />
                <span className="font-sans text-[10px] font-bold tracking-[0.2em] uppercase text-[#999999]">or</span>
                <span className="flex-1 h-px bg-[#E5E2DC]" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="w-full flex items-center justify-center gap-2.5 h-11 border border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] font-sans text-[12.5px] font-semibold tracking-[0.12em] uppercase hover:border-[#1A1A1A] transition-colors disabled:opacity-50"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden>
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                </svg>
                Continue with Google
              </button>

              <p className="text-center text-[12px] text-[#777777] mt-5">
                New to Antwork?{' '}
                <a
                  href="/login"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#FF6D1F] font-semibold hover:underline"
                >
                  Create an account →
                </a>
              </p>
            </div>
          )}
        </div>

        {/* Trust footer */}
        <div className="mt-5 flex items-center justify-center gap-2 font-mono text-[10px] text-[#999999] tracking-[0.15em] uppercase">
          <Lock className="w-3 h-3" />
          <span>OAuth 2.1</span>
          <span className="text-[#D5D0C5]">·</span>
          <span>Encrypted</span>
          <span className="text-[#D5D0C5]">·</span>
          <span>Revocable</span>
        </div>
        <p className="text-center text-[11px] text-[#999999] mt-2">
          Revoke any time from your workspace settings.
        </p>
      </div>
    </div>
  )
}
