'use client'

import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { useAuth } from '@/components/auth/auth-context'
import { ArrowRight, ArrowDown, ArrowUpRight, ChevronRight, CheckCircle2, Loader2, X, AlertTriangle, ExternalLink } from 'lucide-react'
import { MCP_CLIENTS, INSTALL_GRID_CLIENTS, matchMcpClient, McpClientMeta, McpClientId, ANTWORK_MCP_URL } from '@/lib/mcp-install'
import { InstallInstructions, type OnInstallAttempt } from './install-instructions'
import { SetupPromptCard } from './setup-prompt-card'
import { FirstPromptCard } from './first-prompt-card'
import { RaisedButton } from '@/components/ui/raised-button'
import { activation } from '@/lib/analytics'
import { Link } from '@/i18n/routing'
import { ONBOARDING_AI_CLIENT_KEY } from '@/lib/onboarding-questionnaire'

/** The AI the user named in the onboarding questionnaire, if they just did. */
function storedOnboardingClient(): string | null {
  try {
    return window.sessionStorage.getItem(ONBOARDING_AI_CLIENT_KEY)
  } catch {
    // error-reporting: log-only — storage blocked; open nothing, as before.
    return null
  }
}

export interface ConnectedClient {
  clientId: string
  clientName: string
  /** Registration time. The API has always sent it; the stall check needs it. */
  createdAt: string | null
  lastActiveAt: string | null
  /** The app behind the client, from the agent (`resolveMcpClient`). Null until it has called a tool. */
  surface?: string | null
}

/** The last install handoff this session, or null if the user has not taken one.
 *  `at` exists to re-arm the stall timer when the same client is retried. */
interface InstallAttempt {
  clientId: McpClientId
  clientName: string
  method: string
  at: number
}

/**
 * How long after a handoff we treat "still no client" as worth saying something
 * about. Long enough to cover a real connect (open the tab, paste, sign in,
 * approve — comfortably under a minute), short enough that a user who is stuck
 * gets the troubleshooting while they are still on the page.
 */
// Ninety seconds was too tight: the window covers installing a client, pasting
// a config, restarting it, and completing OAuth on our own consent screen, which
// can take longer than that without anything being stuck.
const STALL_AFTER_MS = 180_000

export type InstallPanelMode = 'public' | 'authenticated'

export interface InstallPanelProps {
  /** `authenticated` polls the user's MCP clients and celebrates on connect.
   *  `public` is used on the unauthenticated landing — static status message, no polling. */
  mode: InstallPanelMode
  preselectedClientId?: string | null
  /** Called when the user hits "Continue" after a connection is detected. Only
   *  reachable in `authenticated` mode. */
  onContinue?: () => void
  /** Override the responsive grid layout for the client cards. Lets the parent
   *  squeeze the panel into a narrower column without us hardcoding breakpoints. */
  gridClassName?: string
  /** Hide the built-in "PICK YOURS TO INSTALL ↓" header (parent provides one). */
  hideHeader?: boolean
  /**
   * Drop the idle "listening for your AI client" strip.
   *
   * For hosts that already show that state themselves — the Connections page
   * puts it in the step head, so the strip repeated it a few pixels lower.
   * Only the IDLE state goes: "waiting for Claude", the success card and the
   * stalled warning all say things a generic pill cannot.
   */
  hideIdleStatus?: boolean
  /**
   * Drop the first-prompt card under "Connected". For a host that shows its
   * own, account-aware prompt instead: Connections renders
   * `SetupCompletePrompt` once an account is connected too, and two prompts
   * on one screen ask the reader to choose between them.
   */
  hideFirstPrompt?: boolean
}

export function InstallPanel({
  mode,
  preselectedClientId,
  onContinue,
  gridClassName = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-4',
  hideHeader = false,
  hideIdleStatus = false,
  hideFirstPrompt = false,
}: InstallPanelProps) {
  const t = useTranslations('aiNative.installPanel')
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const wanted = preselectedClientId ?? (mode === 'authenticated' ? storedOnboardingClient() : null)
    return wanted && MCP_CLIENTS.some((c) => c.id === wanted) ? wanted : null
  })
  // The questionnaire's handoff opens the steps once, not on every visit.
  useEffect(() => {
    try {
      window.sessionStorage.removeItem(ONBOARDING_AI_CLIENT_KEY)
    } catch {
      // error-reporting: log-only — storage blocked; nothing was stored either.
    }
  }, [])

  const { user, userProfile, refreshUserProfile } = useAuth()

  // "I won't use an AI." Optimistic so the section responds to the click rather
  // than to a profile round-trip; the durable value is the field on the user.
  const [optOutPending, setOptOutPending] = useState<boolean | null>(null)

  // Authenticated only, and not because the public hero lacks the data — it has
  // it, which is the bug. `aiOptOutAt` is an account preference set on the
  // connections page, and the marketing hero was reading it back: one signed-in
  // visitor saw "You've chosen not to connect an AI" where the grid of eight
  // clients should be, on a page whose whole job is to show what you could
  // install. The hero does not offer the opt-out either (the action below is
  // already gated), so it was rendering a state with no way to reach it from
  // here and no way out of it.
  const optedOut =
    mode === 'authenticated' && (optOutPending ?? Boolean(userProfile?.aiOptOutAt))

  // Nothing to listen for once the user has said they aren't connecting one.
  const connected = useConnectedClientsPolling(mode, !optedOut)
  const [attempt, setAttempt] = useState<InstallAttempt | null>(null)

  const setAiOptOut = async (next: boolean) => {
    setOptOutPending(next)
    if (!user) return
    try {
      const token = await user.getIdToken()
      await fetch('/api/user/ai-preference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ optOut: next }),
      })
      await refreshUserProfile()
    } catch {
      // error-reporting: log-only — a preference that fails to save leaves the
      // section in its default waiting state on the next load, which is the
      // safe direction to fail.
    }
  }

  // Single place the handoff is recorded, so the instructions component stays
  // presentational and the event cannot be double-fired from two call sites.
  const handleAttempt = (client: McpClientMeta): OnInstallAttempt => (method) => {
    activation.aiConnectAttempted(client.id, method)
    setAttempt({
      clientId: client.id,
      clientName: client.name,
      method,
      at: Date.now(),
    })
  }

  // "Fresh" = connected *after* this component mounted. Prevents false
  // celebrations on revisit.
  const initialIds = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (connected && initialIds.current === null) {
      initialIds.current = new Set(connected.map((c) => c.clientId))
    }
  }, [connected])

  const fresh = useMemo(() => {
    if (!connected || !initialIds.current) return []
    return connected.filter((c) => !initialIds.current!.has(c.clientId))
  }, [connected])

  const selectedClient: McpClientMeta | undefined = MCP_CLIENTS.find(
    (c) => c.id === selectedId
  )

  // Connected clients rise to the top so the user immediately sees their
  // state. Stable within each group (preserves MCP_CLIENTS order otherwise).
  const sortedClients = useMemo(() => {
    if (!connected || connected.length === 0) return INSTALL_GRID_CLIENTS
    const connectedIds = new Set(
      connected
        .map((c) => matchMcpClient(c.clientName)?.id)
        .filter((id): id is McpClientId => Boolean(id))
    )
    return [...INSTALL_GRID_CLIENTS].sort((a, b) => {
      const aConn = connectedIds.has(a.id) ? 0 : 1
      const bConn = connectedIds.has(b.id) ? 0 : 1
      return aConn - bConn
    })
  }, [connected])

  return (
    // `hideHeader` means the host page already provides the heading and the
    // column. Keeping the 1100px cap there centred the panel inside the page's
    // wider column, so the cards sat indented from the section text above them.
    <div className={`flex flex-col gap-6 w-full${hideHeader ? '' : ' max-w-[1100px] mx-auto'}`}>
      {/* Live status only in authenticated mode — public landing skips the pill
          since the hero subhead already says "No signup needed." */}
      {mode === 'authenticated' && !optedOut && (
        <ConnectionStatus
          fresh={fresh}
          attempt={attempt}
          onContinue={onContinue}
          hideIdle={hideIdleStatus}
          hideFirstPrompt={hideFirstPrompt}
        />
      )}

      {/* Instruction label */}
      {!hideHeader && (
        <div className="flex items-center gap-2.5 self-center">
          <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#1A1A1A]">
            {t('header')}
          </span>
          <ArrowDown className="w-3.5 h-3.5 text-[#FF6D1F] animate-bounce" strokeWidth={2.5} />
        </div>
      )}

      {/* Said they won't connect one: collapse the grid rather than leave eight
          cards and a spinner waiting for something that isn't coming. One line,
          and a way back. */}
      {optedOut ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 border border-rule bg-band">
          <p className="font-sans text-[13px] text-ink-soft">{t('optOut.state')}</p>
          <button
            type="button"
            onClick={() => void setAiOptOut(false)}
            className="font-sans text-[13px] font-semibold text-flame hover:text-ink transition-colors"
          >
            {t('optOut.undo')}
          </button>
        </div>
      ) : (
      <>
      {/* Client grid */}
      <div className={`grid gap-3 ${gridClassName}`}>
        {sortedClients.map((client) => {
          const matched = connected?.find(
            (c) => matchMcpClient(c.clientName)?.id === client.id
          )
          return (
            <RaisedButton
              key={client.id}
              onClick={() => setSelectedId(client.id)}
              className="group gap-3 px-5 py-4 text-left"
            >
              <span className="relative w-7 h-7 flex items-center justify-center shrink-0">
                <Image
                  src={client.logo}
                  // Decorative: the name is printed right beside it, so a
                  // screen reader would hear it twice (image-redundant-alt).
                  alt=""
                  width={28}
                  height={28}
                  className={`object-contain ${client.invert ? 'brightness-0' : ''}`}
                  unoptimized
                />
              </span>
              <span className="flex flex-col flex-1 min-w-0">
                <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-tight">
                  {client.name}
                </span>
                {matched && (
                  <span className="inline-flex items-center gap-1 mt-0.5 font-sans text-[11px] text-[#16A34A]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#16A34A]" />
                    {t('connected')}
                  </span>
                )}
              </span>
              <ChevronRight className="w-4 h-4 shrink-0 text-[#1A1A1A] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all" />
            </RaisedButton>
          )
        })}
      </div>

      {/* Everything the grid does not cover, which is most AI clients.

          Not on the public landing. The card's copy button is flame-filled,
          and the hero's whole job is to have exactly one of those on screen —
          "Start free". A visitor without an account cannot finish this prompt
          anyway; it tells them to go and sign up, which is the button they
          were already looking at. `/docs/mcp` renders the same card for the
          reader who is actually wiring something up. */}
      {mode === 'authenticated' && <SetupPromptCard />}

      {/* Selected install — modal so the side-by-side hero layout doesn't shift. */}
      {selectedClient && (
        <InstallModal
          client={selectedClient}
          onClose={() => setSelectedId(null)}
          onAttempt={handleAttempt(selectedClient)}
          live={mode === 'authenticated'}
        />
      )}

      {/* The way out, if you aren't going to connect an AI at all.
          Authenticated only; the public landing says it in its hero.

          It used to share this row with a `footerHelp` line — "don't see your
          tool? any MCP client works, paste this URL". `SetupPromptCard` above
          now answers that question with something the reader can act on, so
          the line was repeating the card a few pixels lower with less in it. */}
      {mode === 'authenticated' && (
        <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-2">
          <button
            type="button"
            onClick={() => void setAiOptOut(true)}
            className="shrink-0 font-sans text-[13px] font-semibold text-ink-soft underline underline-offset-2 hover:text-flame transition-colors"
          >
            {t('optOut.action')}
          </button>
        </div>
      )}
      </>
      )}
    </div>
  )
}

/* -------------------------------- polling --------------------------------- */

/**
 * Who is connected, as a single shared poll.
 *
 * This used to be a plain `setInterval(poll, 3000)` inside the hook, which had
 * three problems. Each caller got its own loop, and four components use it —
 * on Connections both InstallPanel and SetupChecklist are mounted, so the page
 * fired two requests every three seconds. It never stopped: the interval ran
 * for as long as the tab was open, long after the client had connected. And it
 * ran just as hard in a background tab. Every one of those requests costs an
 * auth verify plus two Firestore collection queries (see
 * api/user/mcp-clients/route.ts), so an idle workspace tab kept querying
 * every few seconds to watch a value that changes once.
 *
 * Now there is one loop for the whole app, and it adapts:
 *
 *   - one request serves every subscriber, via `useSyncExternalStore`
 *   - nothing is sent while the tab is hidden
 *   - the interval backs off from 3s once the answer stops changing, capped at
 *     30s while nothing is connected and 5 minutes once something is
 *   - it snaps back to 3s the moment the answer changes, or the tab is focused
 *
 * That last rule is the important one. Connecting an AI means leaving for
 * Claude or Cursor and coming back, so returning to the tab is the highest
 * signal moment there is — polling hard *then* and idling otherwise is both
 * cheaper and more responsive than a flat 3s.
 */

const POLL_FAST_MS = 3_000
const POLL_MAX_WAITING_MS = 30_000
const POLL_MAX_SETTLED_MS = 300_000
const POLL_BACKOFF = 1.7

type ClientsSnapshot = ConnectedClient[] | null

const listeners = new Set<() => void>()
let snapshot: ClientsSnapshot = null
let timer: ReturnType<typeof setTimeout> | null = null
let delay = POLL_FAST_MS
let fetchToken: (() => Promise<string>) | null = null
let tokenRefs = 0

function emit() {
  for (const listener of listeners) listener()
}

/** Ids only — the endpoint restamps `lastActiveAt`, which is not a change we care about. */
function sameClients(a: ClientsSnapshot, b: ConnectedClient[]) {
  if (a === null || a.length !== b.length) return false
  // The surface is part of the identity: it arrives after the first tool call
  // and turns "Claude" into Claude Code.
  const ids = new Set(a.map((c) => `${c.clientId}:${c.surface ?? ''}`))
  return b.every((c) => ids.has(`${c.clientId}:${c.surface ?? ''}`))
}

function schedule(ms: number) {
  if (timer) clearTimeout(timer)
  timer = setTimeout(runPoll, ms)
}

function resetToFast() {
  if (listeners.size === 0) return
  delay = POLL_FAST_MS
  schedule(0)
}

async function runPoll() {
  timer = null
  if (listeners.size === 0) return

  // The token provider is installed by an effect, which can land after the
  // store subscription has already armed the first tick. Re-arm rather than
  // return: bailing here used to kill the loop permanently, because `subscribe`
  // only schedules for the *first* listener and by then there was one.
  if (!fetchToken) {
    schedule(500)
    return
  }

  // A hidden tab learns nothing it can show, so stop entirely rather than
  // wake a timer every few seconds to do nothing. `visibilitychange` restarts
  // it — and resets the backoff, which is what makes coming back to the tab
  // the fastest path to noticing a new connection.
  if (typeof document !== 'undefined' && document.hidden) return

  try {
    const token = await fetchToken()
    const res = await fetch('/api/user/mcp-clients', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (res.ok) {
      const data = await res.json()
      const next: ConnectedClient[] = data.clients || []
      if (sameClients(snapshot, next)) {
        const cap = next.length > 0 ? POLL_MAX_SETTLED_MS : POLL_MAX_WAITING_MS
        delay = Math.min(Math.round(delay * POLL_BACKOFF), cap)
      } else {
        snapshot = next
        delay = POLL_FAST_MS
        emit()
      }
    }
  } catch {
    // error-reporting: log-only — this is a poll; the next tick retries.
  }

  if (listeners.size > 0) schedule(delay)
}

/**
 * One immediate fetch, regardless of tab visibility or where the backoff is.
 *
 * The loop above deliberately does nothing while the tab is hidden and backs
 * off to 30s while nothing is connected. Both are right for keeping a snapshot
 * fresh enough to *render*, and both make the snapshot useless for asserting
 * that something has NOT happened — which is exactly what the stall check does.
 *
 * Connecting an AI means leaving this tab for the client's OAuth screen, so at
 * the moment the stall deadline lands the tab has usually been hidden for the
 * whole wait and the snapshot predates the handoff. On 2026-08-30 that reported
 * a stall for a ChatGPT connection that had succeeded 22 seconds earlier.
 *
 * Returns the current list, or null if it could not be read.
 */
async function fetchClientsOnce(): Promise<ConnectedClient[] | null> {
  if (!fetchToken) return null
  try {
    const token = await fetchToken()
    const res = await fetch('/api/user/mcp-clients', {
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!res.ok) return null
    const data = await res.json()
    const next: ConnectedClient[] = data.clients || []
    // Publish it: this is a real observation, and a stall check that has just
    // learned a client landed should also let the UI say so.
    if (!sameClients(snapshot, next)) {
      snapshot = next
      delay = POLL_FAST_MS
      emit()
    }
    return next
  } catch {
    // error-reporting: log-only — the caller treats null as "could not verify"
    // and stays silent rather than reporting a stall it cannot stand behind.
    return null
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  if (listeners.size === 1) {
    delay = POLL_FAST_MS
    schedule(0)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisible)
      window.addEventListener('focus', resetToFast)
    }
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      if (timer) clearTimeout(timer)
      timer = null
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisible)
        window.removeEventListener('focus', resetToFast)
      }
    }
  }
}

function onVisible() {
  if (!document.hidden) resetToFast()
}

const getSnapshot = () => snapshot
const getServerSnapshot = (): ClientsSnapshot => null
/** Unauthenticated callers subscribe to nothing rather than branching on hooks. */
const noopSubscribe = () => () => {}

export function useConnectedClientsPolling(mode: InstallPanelMode, enabled = true) {
  const { user } = useAuth()
  const active = enabled && mode === 'authenticated' && !!user

  // The token provider is shared along with the loop, so it has to outlive any
  // single consumer: more than one can be mounted at once, and navigating away
  // from one must not pull the token out from under the others. Refcounted,
  // and only torn down when the last consumer goes.
  useEffect(() => {
    if (!active || !user) return
    fetchToken = () => user.getIdToken()
    tokenRefs += 1
    resetToFast()
    return () => {
      tokenRefs -= 1
      if (tokenRefs === 0) {
        fetchToken = null
        snapshot = null
      }
    }
  }, [active, user])

  const clients = useSyncExternalStore(
    active ? subscribe : noopSubscribe,
    getSnapshot,
    getServerSnapshot
  )

  return active ? clients : null
}

/* --------------------------------- modal ---------------------------------- */

export function InstallModal({
  client,
  onClose,
  onAttempt,
  live = false,
}: {
  client: McpClientMeta
  onClose: () => void
  onAttempt?: OnInstallAttempt
  /** Poll for this client landing and say so in the footer. Authenticated hosts
   *  only — the public landing has nobody to listen for, and a pulsing
   *  "listening…" there would be describing a loop that isn't running. */
  live?: boolean
}) {
  const t = useTranslations('aiNative.installPanel')

  // The modal covers the panel's own status strip, so while it is open this
  // footer is the only place a connection can be reported. Without it the user
  // finishes in Claude, comes back, and the dialog still reads as step one.
  const connectedClients = useConnectedClientsPolling(live ? 'authenticated' : 'public', live)
  const isConnected = Boolean(
    connectedClients?.some((c) => matchMcpClient(c.clientName)?.id === client.id)
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = prevOverflow
    }
  }, [onClose])

  // Portalled to <body>: rendered in place it shared z-50 with the sticky site
  // header from inside the hero's stacking context, and lost, so a dialog tall
  // enough to hold the walkthrough slid its title under the navigation.
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4 py-8 bg-ink/60 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t('modalAriaLabel', { name: client.name })}
    >
      {/* The dialog itself does not scroll — the body does. A single scroll
          container put the header and the live footer out of reach on a short
          viewport, which are the two things that stay useful while you are in
          another app pasting the URL. */}
      <div
        className={`relative flex flex-col w-full ${client.walkthrough?.media ? 'max-w-[760px]' : 'max-w-[600px]'} max-h-[calc(100svh-4rem)] rounded-[4px] bg-paper border-[1.5px] border-ink shadow-[0_3px_0_0_theme(colors.lift)]`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3.5 shrink-0 pt-6 px-[26px] pb-5 border-b border-rule">
          <span className="flex items-center justify-center w-10 h-10 shrink-0 rounded-[4px] bg-band border-[1.5px] border-ink">
            <Image
              src={client.logo}
              alt=""
              width={20}
              height={20}
              className={`object-contain ${client.invert ? 'brightness-0' : ''}`}
              unoptimized
            />
          </span>
          <div className="flex flex-col gap-[5px] flex-1 min-w-0">
            <h3 className="font-ibm-plex text-[24px] font-bold leading-7 text-ink">
              {t('modalTitle', { name: client.name })}
            </h3>
            <span className="font-mono text-[10px] uppercase tracking-[0.09em] text-ink-warm">
              {t('transport')}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('closeLabel')}
            className="inline-flex items-center justify-center w-7 h-7 shrink-0 rounded-[3px] border border-rule-strong text-ink-warm hover:text-ink hover:bg-band transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto pt-[22px] px-[26px] pb-6">
          {/* The same body as the landing hero's modal, connected or not: the
              walkthrough is how someone reconnects, adds a second workspace or
              shows a colleague, and swapping it for the first-prompt card once
              the client connected meant the dashboard's Claude and ChatGPT
              tiles opened a different dialog from the hero's. Connection is
              still said in the footer, and the first prompt still greets the
              moment a connection lands, in the panel's celebration. */}
          <InstallInstructions client={client} onAttempt={onAttempt} />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 shrink-0 pt-[15px] px-[26px] pb-4 bg-band border-t-[1.5px] border-rule-strong rounded-b-[3px]">
          {live ? (
            <span className="flex items-center gap-2.5 flex-1 min-w-0 font-sans text-[13px] text-ink-soft">
              {isConnected ? (
                <>
                  <CheckCircle2 className="w-[15px] h-[15px] shrink-0 text-ok" />
                  {t('connectedFrom', { name: client.name })}
                </>
              ) : (
                <>
                  <span className="w-[7px] h-[7px] shrink-0 rounded-full bg-flame animate-pulse" />
                  {t('listeningFor', { name: client.name })}
                </>
              )}
            </span>
          ) : (
            <span className="flex-1" />
          )}
          <Link
            href="/docs/mcp/troubleshooting"
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-1.5 shrink-0 font-sans text-[13px] font-semibold text-ink hover:text-flame transition-colors"
          >
            {t('troubleshoot')}
            <ArrowUpRight className="w-[13px] h-[13px] text-ink-warm group-hover:text-flame transition-colors" />
          </Link>
        </div>
      </div>
    </div>,
    document.body
  )
}

/* ----------------------------- status variants ---------------------------- */

function ConnectionStatus({
  fresh,
  attempt,
  onContinue,
  hideIdle,
  hideFirstPrompt,
}: {
  fresh: ConnectedClient[]
  attempt: InstallAttempt | null
  onContinue?: () => void
  hideIdle?: boolean
  hideFirstPrompt?: boolean
}) {
  const t = useTranslations('aiNative.installPanel')
  const [stalled, setStalled] = useState(false)
  const reportedFor = useRef<number | null>(null)
  const connectedNow = fresh.length > 0

  // Re-arms on every attempt, including a retry of the same client.
  useEffect(() => {
    setStalled(false)
    if (!attempt) return
    const id = setTimeout(() => setStalled(true), STALL_AFTER_MS)
    return () => clearTimeout(id)
  }, [attempt])

  // Reported once per attempt, and never once the client has landed — a slow
  // but successful connect is not a stall.
  //
  // `connectedNow` alone is not enough to say that. It reads the shared poller,
  // which stops entirely while the tab is hidden and backs off to 30s
  // otherwise — and the user spends this whole window in the client's OAuth
  // screen with this tab in the background, so at the deadline the snapshot is
  // routinely older than the handoff. Absence in a stale snapshot is not
  // absence. Confirm against the server before claiming the handoff failed.
  //
  // `reportedFor` is claimed BEFORE the await, so the effect re-running while
  // the check is in flight cannot fire a second one.
  useEffect(() => {
    if (!stalled || !attempt || connectedNow) return
    if (reportedFor.current === attempt.at) return
    reportedFor.current = attempt.at

    let cancelled = false
    void (async () => {
      const live = await fetchClientsOnce()
      if (cancelled) return
      // Null means we could not verify. Silence beats a stall we cannot stand
      // behind: this event is the denominator for handoffs that never come
      // back, so a false one corrupts the exact number it exists to produce.
      if (live === null) return

      // A client that registered AFTER this attempt began is proof the handoff
      // worked, whatever name it registered under. This is the check that was
      // missing, and name matching alone could not stand in for it: the install
      // panel offers "Claude" (desktop) and "Claude Code" as separate entries,
      // while the OAuth client registers whatever string the client sends — so
      // tapping one and installing the other read as a stall on a connection
      // that plainly succeeded.
      //
      // Scoped to clients newer than the attempt, so it does not swallow the
      // case the name check exists for: someone with Claude already connected
      // who then tries ChatGPT and gives up HAS stalled, and that pre-existing
      // Claude registration is older than this attempt.
      const since = new Date(attempt.at).getTime()
      if (live.some((c) => c.createdAt && new Date(c.createdAt).getTime() >= since)) return

      // Match the client the user actually went to install, not "any client".
      if (live.some((c) => matchMcpClient(c.clientName)?.id === attempt.clientId)) return
      activation.aiConnectStalled(
        attempt.clientId,
        attempt.method,
        Math.round(STALL_AFTER_MS / 1000)
      )
    })()

    return () => {
      cancelled = true
    }
  }, [stalled, attempt, connectedNow])

  if (!connectedNow && attempt && stalled) {
    return <StalledStatus attempt={attempt} />
  }

  if (!connectedNow && attempt) {
    return (
      <div className="inline-flex items-center gap-3 px-5 py-3 bg-[#FAF7F1] border border-[#E5E2DC] self-start">
        <Loader2 className="w-4 h-4 text-[#FF6D1F] animate-spin" />
        <span className="font-sans text-[13px] font-medium text-[#1A1A1A]">
          {t('waitingFor', { name: attempt.clientName })}
        </span>
      </div>
    )
  }

  if (!connectedNow) {
    // The host already says this. Note the two branches above still render:
    // naming the client you just clicked, and warning that it has stalled, are
    // both more than "listening".
    if (hideIdle) return null

    return (
      <div className="inline-flex items-center gap-3 px-5 py-3 bg-[#FAF7F1] border border-[#E5E2DC] self-start">
        <Loader2 className="w-4 h-4 text-[#FF6D1F] animate-spin" />
        <span className="font-sans text-[13px] font-medium text-[#1A1A1A]">
          {t('listening')}
        </span>
      </div>
    )
  }

  const first = fresh[0]
  const firstMeta = matchMcpClient(first.clientName)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-5 py-4 bg-[#F1F8F4] border border-[#BBE3C9]">
        <div className="flex items-center gap-3">
          <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
          <div className="flex flex-col">
            <span className="font-sans text-[14px] font-semibold text-[#1A1A1A]">
              {t('connectedFrom', { name: first.clientName })}
            </span>
            <span className="font-sans text-[12px] text-[#555555]">
              {fresh.length > 1
                ? t('moreReady', { count: fresh.length - 1 })
                : t('next')}
            </span>
          </div>
        </div>
        {onContinue && (
          <button
            type="button"
            onClick={onContinue}
            className="inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#1A1A1A] text-[#FDFCF9] font-sans text-[13px] font-semibold hover:bg-[#FF6D1F] hover:text-[#1A1A1A] transition-colors"
          >
            {t('continue')}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {!hideFirstPrompt && (
        <FirstPromptCard
          clientId={firstMeta?.id ?? 'other'}
          clientName={firstMeta?.name ?? first.clientName}
        />
      )}
    </div>
  )
}

/**
 * Shown when a handoff has produced nothing for STALL_AFTER_MS.
 *
 * The page used to say "Listening for your AI client to connect…" forever, in
 * exactly the same words whether the user had done nothing or had been trying
 * for a quarter of an hour. This says the attempt was seen, names the two
 * things that actually go wrong, and re-shows the server URL so the user does
 * not have to close the modal to find it again.
 */
function StalledStatus({ attempt }: { attempt: InstallAttempt }) {
  const t = useTranslations('aiNative.installPanel')
  // Gemini CLI fails silently in two ways the generic advice does not cover
  // (settings written nowhere without `--scope user`; MCP servers disabled in
  // an untrusted folder), so it gets its own hint and the command to re-run.
  const install = MCP_CLIENTS.find((c) => c.id === attempt.clientId)?.install
  const isGeminiCli = attempt.clientId === 'gemini-cli' && install?.kind === 'command'
  const snippet = isGeminiCli && install?.kind === 'command' ? install.command : ANTWORK_MCP_URL

  return (
    <div className="flex flex-col gap-3 px-5 py-4 bg-[#FFF6E5] border border-[#F5D38B]">
      <div className="flex gap-3">
        <AlertTriangle className="w-4 h-4 text-[#B8730A] shrink-0 mt-0.5" />
        <div className="flex flex-col gap-1 min-w-0">
          <span className="font-sans text-[14px] font-semibold text-[#1A1A1A] leading-snug">
            {t('stalledTitle', { name: attempt.clientName })}
          </span>
          <span className="font-sans text-[12.5px] text-[#5C4A1F] leading-[1.5]">
            {/* ChatGPT fails earlier than the generic advice assumes: with
                Developer mode off there is no + to press, so ChatGPT never
                reaches us at all (2026-09-25: two attempts, zero requests in
                the agent logs, then the URL opened in a browser tab). */}
            {attempt.clientId === 'chatgpt'
              ? t('stalledBodyChatgpt')
              : isGeminiCli
                ? t('stalledBodyGeminiCli')
                : t('stalledBody', { name: attempt.clientName })}
          </span>
        </div>
      </div>

      <div className="flex items-stretch border border-[#F5D38B] bg-[#FDFCF9] ml-7">
        <code className="flex-1 px-3 py-2 font-mono text-[12.5px] text-[#1A1A1A] overflow-x-auto">
          {snippet}
        </code>
      </div>

      <Link
        href="/docs/mcp/troubleshooting"
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1 ml-7 font-sans text-[12.5px] font-semibold text-[#B8730A] underline-offset-2 hover:underline self-start"
      >
        {t('stalledHelpLink')}
        <ExternalLink className="w-3 h-3" />
      </Link>
    </div>
  )
}
