'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { collection, getDocs, query, where } from 'firebase/firestore'
import { ArrowUpRight, Check, Copy, Plus } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { WorkspaceNameField } from '@/components/workspace/workspace-name-field'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useSubscription } from '@/hooks/use-subscription'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AccountPickerModal, isPickerPlatform } from '@/components/connections/account-picker-modal'
import { InstagramAccountCheck, instagramCheckNeeded } from '@/components/socials/instagram-account-check'
import { useRouter } from '@/i18n/routing'
import { db } from '@/lib/firebase'
import { activation, trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { matchMcpClient, type McpClientId } from '@/lib/mcp-install'
import { aiChatUrl } from '@/lib/ai-chat-url'
import { raisedButtonClass } from '@/components/ui/raised-button'
import {
  firstAccountIntent,
  firstAccountPromptKey,
  type FirstAccountIntent,
} from '@/lib/connections/first-account-prompt'
import { includedRemaining, normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { isBillableAccount } from '@/lib/socials/billable-account'
import { clearPendingConnect, markConnectStarted, takeAbandonedConnect } from '@/lib/connections/pending-connect'
import { fetchConnectTicket } from '@/lib/socials/connect-ticket-client'
import { reportClientFailure } from '@/lib/client-failure'
import { isConnectComingSoon, parseConnectIntent, type ConnectPlatform } from '@/lib/connections/connect-intent'
import {
  FROM_CONSENT_PARAM,
  SETUP_PARAM,
  clearFirstAccountSetup,
  firstAccountPath,
  markFirstAccountSetup,
  parseSetupClient,
} from '@/lib/connections/first-account-setup'

/**
 * "Where should <client> post?" — the tab the consent page opens for an account
 * with nothing to post to. See `first-account-setup.ts` for why it is a tab.
 *
 * Two states on one route: the platform list, and `?connected=<platform>`,
 * which Connections sends a successful OAuth back to. Pencil: "Connect step —
 * Pick where Claude posts" and "Connect step — Connected, back to Claude".
 */

/** The order the step lists networks in, Instagram first. */
const PLATFORMS: { id: ConnectPlatform; logo: string }[] = [
  { id: 'instagram', logo: '/instagram-logo.png' },
  { id: 'facebook', logo: '/facebook-logo.svg' },
  { id: 'linkedin', logo: '/linkedin-logo.svg' },
  { id: 'tiktok', logo: '/tiktok-logo.svg' },
  { id: 'x', logo: '/x-logo.svg' },
  { id: 'youtube', logo: '/youtube-logo.svg' },
  { id: 'threads', logo: '/threads-logo.webp' },
  { id: 'pinterest', logo: '/pinterest-logo.svg' },
  { id: 'bluesky', logo: '/bluesky-logo.svg' },
]

const LOGO = Object.fromEntries(PLATFORMS.map((p) => [p.id, p.logo])) as Record<ConnectPlatform, string>

const EYEBROW = 'font-mono text-[10px] font-semibold uppercase tracking-[0.14em]'

function Stepper({ done }: { done: boolean }) {
  const t = useTranslations('firstAccount')
  const steps = [t('steps.account'), t('steps.allow'), t('steps.pick')]
  return (
    <div
      className={`flex items-center gap-2.5 px-5 sm:px-7 py-3 border-b border-rule-strong ${done ? 'bg-[#E8F3EC]' : 'bg-band'}`}
    >
      {steps.map((label, i) => {
        const active = !done && i === 2
        return (
          <div key={label} className={`flex items-center gap-2.5 ${i < 2 ? 'flex-1' : ''}`}>
            <span className="flex items-center gap-1.5 shrink-0">
              <span
                className={`w-[18px] h-[18px] rounded-full flex items-center justify-center ${active ? 'bg-flame' : 'bg-ok'}`}
              >
                {active ? (
                  <span className="font-mono text-[10px] font-bold text-white">3</span>
                ) : (
                  <Check className="w-[11px] h-[11px] text-white" strokeWidth={3} />
                )}
              </span>
              {/* Only the current step is named on a phone; three labels do not fit. */}
              <span
                className={`${EYEBROW} tracking-[0.1em] ${active ? 'text-ink' : done ? 'text-ok' : 'text-[#8C857D]'} ${active || (done && i === 2) ? '' : 'hidden sm:inline'}`}
              >
                {label}
              </span>
            </span>
            {i < 2 && <span className="flex-1 h-px bg-ok" />}
          </div>
        )
      })}
    </div>
  )
}

/**
 * The way back to the AI, with the next step already in the chat.
 *
 * Where the client has a prefill link (`aiChatUrl`) this is that link, labelled
 * with what it will do; it copies too, so a client that drops the prefill is
 * one paste away. Elsewhere (Codex, VS Code, an unknown client) it copies.
 * See `first-account-prompt.ts` for which prompt each state gets.
 */
function AiHandoff({
  intent,
  client,
  clientId,
  platformName,
  handle,
  variant,
}: {
  intent: FirstAccountIntent
  client: string
  clientId: McpClientId | undefined
  platformName: string
  handle: string
  variant: 'primary' | 'neutral'
}) {
  const t = useTranslations('firstAccount.handoff')
  const [copied, setCopied] = useState(false)
  const prompt = t(firstAccountPromptKey(intent), { platform: platformName, handle })
  const url = clientId ? aiChatUrl(clientId, prompt) : null
  const platform = intent.kind === 'first_post' ? intent.platform : undefined

  const copy = async (action: 'copy' | 'open_app') => {
    activation.aiFirstPromptCopied(clientId ?? 'other', {
      surface: 'first_account',
      action,
      ...(platform ? { platform } : {}),
    })
    try {
      await navigator.clipboard.writeText(prompt)
    } catch {
      // error-reporting: log-only — the clipboard is permission-gated; with a
      // link the prompt is already in the chat, without one the label stays.
      return
    }
    if (action === 'copy') {
      setCopied(true)
      setTimeout(() => setCopied(false), 2400)
    }
  }

  const className = raisedButtonClass(variant, 'md', 'justify-center text-center max-w-full')
  if (url) {
    return (
      <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => void copy('open_app')} className={className}>
        {intent.kind === 'connect'
          ? t('openConnect', { client })
          : t('openPost', { platform: platformName, client })}
        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" aria-hidden />
      </a>
    )
  }
  return (
    <button type="button" onClick={() => void copy('copy')} className={className}>
      {copied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
      {copied ? t('copied', { client }) : t('copy', { client })}
    </button>
  )
}

function FirstAccountStep() {
  const t = useTranslations('firstAccount')
  const tPlatforms = useTranslations('firstAccount.platforms')
  const tErrorToasts = useTranslations('socials.toasts.errors')
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user, userProfile } = useAuth()
  const { currentWorkspace, workspaces, setCurrentWorkspace, loading } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { subscription } = useSubscription()

  const client = parseSetupClient(searchParams.get('client')) ?? t('yourAi')
  const connected = parseConnectIntent(searchParams.get('connected'))
  const checkoutCancelled = !connected && searchParams.get('notice') === 'checkout_cancelled'
  // LinkedIn, Facebook and YouTube come back needing an account picked.
  // Connections forwards that here, so the picker opens over the step and not
  // over the full app (see the forwarding effect on Connections).
  const selectParam = searchParams.get('select')
  const sessionIdParam = searchParams.get('sessionId')
  const picker =
    !connected && isPickerPlatform(selectParam) && sessionIdParam
      ? { platform: selectParam, sessionId: sessionIdParam }
      : null
  const clientMeta = matchMcpClient(client)
  const fromConsent = searchParams.get(FROM_CONSENT_PARAM) === '1'
  const hasPicker = picker !== null
  const [starting, setStarting] = useState<ConnectPlatform | null>(null)
  const [instagramCheckOpen, setInstagramCheckOpen] = useState(false)
  // A connect started from this step whose provider never called back: the
  // user left Instagram's (or anyone's) screen another way and is back here.
  const [abandoned, setAbandoned] = useState<ConnectPlatform | null>(null)

  // Once per mount, the step's twin of SocialsTab's abandoned-connect check.
  // A provider round trip that ends in an outcome lands on Connections, which
  // forwards here with `connected`, `select` or `notice`; arriving with none
  // of them while a connect is pending means the user came back without
  // finishing. One cause is an Instagram personal account, refused on Instagram's own
  // screen, so that one reopens the Professional-account
  // question with the fix under it.
  const abandonCheckedRef = useRef(false)
  useEffect(() => {
    if (abandonCheckedRef.current) return
    abandonCheckedRef.current = true
    if (connected || selectParam || searchParams.get('notice')) {
      // An outcome came back, so the pending connect is accounted for.
      clearPendingConnect()
      return
    }
    const pending = takeAbandonedConnect()
    if (!pending) return
    trackEvent(EVENTS.SOCIAL_CONNECT_ABANDONED, {
      platform: pending.platform,
      seconds_away: pending.secondsAway,
      surface: 'first_account',
    })
    const platform = parseConnectIntent(pending.platform)
    if (!platform) return
    setAbandoned(platform)
    if (platform === 'instagram') setInstagramCheckOpen(true)
  }, [connected, selectParam, searchParams])

  // Straight from the consent page with an account already connected (the
  // consent page read "none" before the user connected one in another tab):
  // nothing to ask, so show the connected screen for that account. Only this
  // arrival: "Add another account" opens the same list on purpose.
  useEffect(() => {
    if (!fromConsent || connected || hasPicker || !user?.uid) return
    let cancelled = false
    void getDocs(query(collection(db, 'social_accounts'), where('ownerId', '==', user.uid)))
      .then((snap) => {
        if (cancelled) return
        const existing = snap.docs.map((d) => d.data()).find((d) => isBillableAccount(d))
        const platform = parseConnectIntent(typeof existing?.platform === 'string' ? existing.platform : null)
        if (platform) router.replace(firstAccountPath(client, platform))
      })
      .catch(() => {
        // error-reporting: log-only — without the answer the list shows, which
        // is the step as it was; the user can still connect or skip.
      })
    return () => {
      cancelled = true
    }
  }, [fromConsent, connected, hasPicker, user?.uid, client, router])

  // Re-armed on every visit to the list, so a second "Add another account"
  // comes back here too. The connected screen is the end: it clears it.
  useEffect(() => {
    if (connected) clearFirstAccountSetup()
    else markFirstAccountSetup(client)
  }, [client, connected])

  // On Claude Desktop the app takes focus back after the sign-in and this tab
  // sits behind it in the browser, so the tab's title is what has to say
  // there is a step left. It changes once the account is connected.
  useEffect(() => {
    document.title = connected
      ? t('tabTitle.connected', { client })
      : t('tabTitle.pick', { client })
  }, [client, connected, t])

  const viewTracked = useRef<string | null>(null)
  useEffect(() => {
    const key = connected ?? 'pick'
    if (viewTracked.current === key) return
    viewTracked.current = key
    trackEvent(EVENTS.FIRST_ACCOUNT_STEP_VIEWED, {
      client_name: client,
      state: connected ? 'connected' : 'pick',
      ...(connected ? { platform: connected } : {}),
    })
  }, [client, connected])

  // How many free accounts are left, owner-wide, for "N more free". Same rule
  // the picker prices with; the server is still the authority on the charge.
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)
  const [billable, setBillable] = useState<number | null>(null)
  useEffect(() => {
    if (!user?.uid || !connected) return
    let cancelled = false
    void getDocs(query(collection(db, 'social_accounts'), where('ownerId', '==', user.uid)))
      .then((snap) => {
        if (!cancelled) setBillable(snap.docs.filter((d) => isBillableAccount(d.data())).length)
      })
      .catch(() => {
        // error-reporting: log-only — this only words a hint; without it the
        // "more free" tag is simply not shown.
      })
    return () => {
      cancelled = true
    }
  }, [user?.uid, connected, socialAccounts.length])
  const freeLeft = billable === null ? null : includedRemaining(billable, allowance)

  // This route is outside `/workspace/<id>`, so nothing else selects one. /home
  // does on its way here, but a reload or a link straight to the step arrives
  // with none and would spin forever. Pick the last-used workspace, else
  // the first; with none at all, /home is what creates one, so go back through it.
  useEffect(() => {
    if (loading || currentWorkspace) return
    if (workspaces.length === 0) {
      router.replace(`/home?${SETUP_PARAM}=${encodeURIComponent(client)}`)
      return
    }
    const last = workspaces.find((w) => w.id === userProfile?.lastWorkspaceId)
    void setCurrentWorkspace(last ?? workspaces[0])
  }, [loading, currentWorkspace, workspaces, userProfile?.lastWorkspaceId, setCurrentWorkspace, router, client])

  const startConnect = async (platform: ConnectPlatform) => {
    if (!user || !currentWorkspace || starting) return
    setStarting(platform)
    trackEvent(EVENTS.FIRST_ACCOUNT_PLATFORM_CHOSEN, { client_name: client, platform })
    markFirstAccountSetup(client)
    // The same start SocialsTab makes: the route authenticates the initiator by
    // a short-lived connect ticket (never the ID token, which would be logged
    // with the URL) and never trusts the query-string userId.
    const url = new URL(`/api/socials/${platform}/connect`, window.location.origin)
    url.searchParams.set('workspaceId', currentWorkspace.id)
    url.searchParams.set('userId', user.uid)
    try {
      url.searchParams.set('ticket', await fetchConnectTicket(user, currentWorkspace.id))
    } catch (error) {
      reportClientFailure(error, 'first_account.connect_ticket', { platform })
      setStarting(null)
      return
    }
    markConnectStarted(platform)
    window.location.assign(url.toString())
  }

  const skip = () => {
    trackEvent(EVENTS.FIRST_ACCOUNT_SKIPPED, { client_name: client })
    clearFirstAccountSetup()
    router.push('/home')
  }

  // Only until a workspace is selected. `loading` alone must not swap the step
  // for a spinner: WorkspaceNameField refreshes the list on mount, and
  // unmounting it here would make it mount, and refresh, again.
  if (!currentWorkspace) return <BrandedLoading />

  const platformName = connected ? tPlatforms(`${connected}.name`) : ''
  const account = connected
    ? [...socialAccounts]
        .filter((a) => a.platform === connected)
        .sort((a, b) => b.connectedAt.getTime() - a.connectedAt.getTime())[0]
    : undefined
  const handle = account?.accountHandle || account?.accountName || platformName

  const card = 'w-full max-w-[560px] bg-paper border-[1.5px] border-ink rounded-[4px] shadow-[0_3px_0_0_theme(colors.lift)] overflow-hidden'
  const title = 'font-ibm-plex text-[25px] sm:text-[30px] leading-[1.1] font-bold text-ink text-center'
  const sub = 'text-[14px] sm:text-[14.5px] leading-[1.55] text-ink-soft text-center'

  return (
    <div className="h-svh overflow-auto bg-band">
      <div className="min-h-full flex flex-col items-center justify-center gap-5 px-4 py-6 sm:py-12">
        {connected ? (
          <div className={card}>
            <Stepper done />
            <div className="flex flex-col items-center gap-4 px-5 sm:px-9 pt-7 pb-5">
              <div className="flex items-center gap-3 pl-2.5 pr-4 py-2.5 bg-paper border-[1.5px] border-ok rounded-[4px] max-w-full">
                <Image src={LOGO[connected]} alt={platformName} width={30} height={30} className="w-[30px] h-[30px] shrink-0" />
                <div className="min-w-0">
                  <p className="text-[14.5px] font-semibold text-ink truncate">{handle}</p>
                  <p className={`${EYEBROW} text-[9px] tracking-[0.1em] text-ok`}>
                    {t('connected.meta', { platform: platformName })}
                  </p>
                </div>
                <span className="w-5 h-5 rounded-full bg-ok flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3 text-white" strokeWidth={3} />
                </span>
              </div>
              <div className="w-full flex flex-col items-center gap-2">
                <p className={`${EYEBROW} text-ok`}>{t('connected.eyebrow')}</p>
                <h1 className={title}>{t('connected.title', { client })}</h1>
                <p className={sub}>{t('connected.body', { client, handle })}</p>
              </div>
            </div>
            <div className="px-5 sm:px-9 pb-3">
              <WorkspaceNameField client={client} />
            </div>
            <div className="px-5 sm:px-9 pb-6 flex justify-center">
              <AiHandoff
                intent={firstAccountIntent(connected)}
                client={client}
                clientId={clientMeta?.id}
                platformName={platformName}
                handle={handle}
                variant="primary"
              />
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 px-5 sm:px-9 py-4 bg-band border-t-[1.5px] border-rule-strong">
              <button
                type="button"
                onClick={() => router.replace(firstAccountPath(client))}
                className="flex items-center gap-1.5 text-[13px] font-semibold text-flame hover:text-ink transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                {t('connected.addAnother')}
                {freeLeft !== null && freeLeft > 0 && Number.isFinite(freeLeft) && (
                  <span className={`${EYEBROW} text-[9px] tracking-[0.1em] text-ok ml-1`}>
                    {t('connected.freeLeft', { count: freeLeft })}
                  </span>
                )}
              </button>
              <p className="text-[12.5px] text-ink-muted">{t('connected.close')}</p>
            </div>
          </div>
        ) : (
          <>
            <div className={card}>
              <Stepper done={false} />
              <div className="flex flex-col items-center gap-4 px-5 sm:px-9 pt-7 pb-5">
                <div className="flex items-center gap-[13px]" aria-hidden>
                  <span className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center">
                    <Image src="/logo.svg" alt="" width={24} height={24} />
                  </span>
                  <span className="w-[22px] h-[22px] rounded-full bg-ok flex items-center justify-center">
                    <Check className="w-[13px] h-[13px] text-white" strokeWidth={3} />
                  </span>
                  <span className="w-[46px] h-[46px] bg-band border-[1.5px] border-ink rounded-[4px] flex items-center justify-center overflow-hidden">
                    {clientMeta?.logo ? (
                      <Image src={clientMeta.logo} alt="" width={24} height={24} className="w-6 h-6 object-contain" />
                    ) : (
                      <span className="font-ibm-plex text-[20px] font-bold text-ink">{client[0]?.toUpperCase()}</span>
                    )}
                  </span>
                </div>
                <div className="w-full flex flex-col items-center gap-2">
                  <p className={`${EYEBROW} text-ok`}>{t('pick.eyebrow', { client })}</p>
                  <h1 className={title}>{t('pick.title', { client })}</h1>
                  <p className={sub}>{allowance === null
                      ? t('pick.bodyIncluded', { client })
                      : t('pick.body', { client, free: allowance })}</p>
                </div>
              </div>
              {checkoutCancelled && (
                <div className="px-5 sm:px-9 pb-4">
                  <p
                    role="status"
                    className="px-3.5 py-2.5 bg-band border border-rule-strong rounded-[4px] text-[12.5px] leading-[1.5] text-ink-soft"
                  >
                    {t('pick.checkoutCancelled')}
                  </p>
                </div>
              )}
              {abandoned && (
                <div className="px-5 sm:px-9 pb-4">
                  <p
                    role="status"
                    className="px-3.5 py-2.5 bg-band border border-rule-strong rounded-[4px] text-[12.5px] leading-[1.5] text-ink-soft"
                  >
                    {abandoned === 'instagram'
                      ? tErrorToasts('connectAbandonedInstagram')
                      : t('pick.abandoned', { platform: tPlatforms(`${abandoned}.name`) })}
                  </p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 px-5 sm:px-9 pb-6">
                {PLATFORMS.map(({ id, logo }) => {
                  const lead = id === 'instagram'
                  const comingSoon = isConnectComingSoon(id, user?.uid)
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        if (
                          id === 'instagram' &&
                          instagramCheckNeeded(socialAccounts.some((a) => a.platform === 'instagram'))
                        ) {
                          setInstagramCheckOpen(true)
                          return
                        }
                        void startConnect(id)
                      }}
                      disabled={starting !== null || comingSoon}
                      className={`group flex items-center gap-3 px-3 py-2.5 text-left bg-paper rounded-[4px] transition-colors disabled:opacity-60 ${
                        lead
                          ? 'border-[1.5px] border-ink shadow-[0_2px_0_0_theme(colors.lift)]'
                          : 'border border-rule-strong hover:border-ink'
                      }`}
                    >
                      <Image src={logo} alt="" width={24} height={24} className="w-6 h-6 shrink-0 object-contain" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[14px] font-semibold text-ink">{tPlatforms(`${id}.name`)}</span>
                        <span className="block text-[11.5px] leading-[1.35] text-ink-muted">
                          {comingSoon ? t('pick.comingSoon') : tPlatforms(`${id}.hint`)}
                        </span>
                      </span>
                      <ArrowUpRight
                        className={`w-[15px] h-[15px] shrink-0 ${starting === id ? 'animate-pulse text-flame' : lead ? 'text-flame' : 'text-[#8C857D] group-hover:text-ink'}`}
                      />
                    </button>
                  )
                })}
              </div>
              {instagramCheckOpen && (
                <div className="px-5 sm:px-9 pb-6 -mt-2">
                  <InstagramAccountCheck
                    surface="first_account"
                    onContinue={() => {
                      setInstagramCheckOpen(false)
                      void startConnect('instagram')
                    }}
                    onCancel={() => setInstagramCheckOpen(false)}
                  />
                </div>
              )}
              <div className="flex flex-col items-center gap-2 px-5 sm:px-9 pb-6">
                <p className="text-[12.5px] text-ink-muted text-center">{t('handoff.connectHint', { client })}</p>
                <AiHandoff
                  intent={firstAccountIntent(null)}
                  client={client}
                  clientId={clientMeta?.id}
                  platformName=""
                  handle=""
                  variant="neutral"
                />
              </div>
              <div className="flex flex-col sm:flex-row items-center justify-between gap-2.5 px-5 sm:px-9 py-4 bg-band border-t-[1.5px] border-rule-strong">
                <p className="text-[12.5px] text-ink-muted text-center sm:text-left">{t('pick.later')}</p>
                <button
                  type="button"
                  onClick={skip}
                  className="text-[13px] font-semibold text-ink-soft underline underline-offset-2 hover:text-ink transition-colors"
                >
                  {t('pick.skip')}
                </button>
              </div>
            </div>
            <p className="max-w-[560px] text-center text-[12.5px] text-ink-muted">{t('pick.tip')}</p>
          </>
        )}
      </div>
      {picker && (
        <AccountPickerModal
          platform={picker.platform}
          sessionId={picker.sessionId}
          onClose={() => router.replace(firstAccountPath(client))}
          onConnected={(platform) => router.replace(firstAccountPath(client, platform))}
        />
      )}
    </div>
  )
}

export default function FirstAccountPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <FirstAccountStep />
    </Suspense>
  )
}
