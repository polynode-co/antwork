'use client'

import { Suspense, useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ArrowUpRight, Bot, Check, Plus } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { WorkspaceNameField } from '@/components/workspace/workspace-name-field'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useSubscription } from '@/hooks/use-subscription'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { AccountPickerModal, isPickerPlatform } from '@/components/connections/account-picker-modal'
import {
  InstagramAccountCheck,
  forgetInstagramConfirmed,
  instagramCheckNeeded,
} from '@/components/socials/instagram-account-check'
import { useRouter } from '@/i18n/routing'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { matchMcpClient } from '@/lib/mcp-install'
import { firstAccountIntent } from '@/lib/connections/first-account-prompt'
import { AiHandoff } from '@/components/onboarding/ai-handoff'
import { includedRemaining, normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { isBillableAccount } from '@/lib/socials/billable-account'
import { clearPendingConnect, markConnectStarted, takeAbandonedConnect } from '@/lib/connections/pending-connect'
import { fetchConnectTicket } from '@/lib/socials/connect-ticket-client'
import { reportClientFailure } from '@/lib/client-failure'
import { isConnectComingSoon, parseConnectIntent, type ConnectPlatform } from '@/lib/connections/connect-intent'
import { canUsePlatform } from '@/lib/platforms/gated'
import {
  FROM_CONSENT_PARAM,
  NETWORKS_PARAM,
  parseNetworks,
  SETUP_PARAM,
  clearFirstAccountSetup,
  firstAccountPath,
  markFirstAccountSetup,
  parseSetupClient,
} from '@/lib/connections/first-account-setup'
import { fetchOwnedAccounts, fetchWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import { isPickerSessionSpent } from '@/lib/connections/pending-picker'
import { browserConnectDevice, metaConnectDeviceProps } from '@/lib/socials/connect-device'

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
  { id: 'discord', logo: '/discord-logo.svg' },
  { id: 'mastodon', logo: '/mastodon-logo.svg' },
  { id: 'telegram', logo: '/telegram-logo.svg' },
  { id: 'google_business', logo: '/google-business-logo.png' },
  { id: 'slack', logo: '/slack-logo.svg' },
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
                  <span className="font-mono text-[10px] font-bold text-ink">3</span>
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

function FirstAccountStep() {
  const t = useTranslations('firstAccount')
  const tPlatforms = useTranslations('firstAccount.platforms')
  const searchParams = useSearchParams()
  const router = useRouter()
  const { user, userProfile, access, loading: authLoading } = useAuth()
  const { currentWorkspace, workspaces, setCurrentWorkspace, loading } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  // The auth guard draws this page while it is still checking
  // (`paintsWhileChecking`), so the step's card is on screen from the server's
  // HTML. Until the check has settled the card is only a picture: nothing on it
  // can be pressed, and the effects that write or count wait too.
  const settled = !authLoading && !!userProfile && !(subscriptionLoading && !subscription)

  const namedClient = parseSetupClient(searchParams.get('client'))
  const client = namedClient ?? t('yourAi')
  // "your AI" mid-sentence, "Your AI" where a sentence starts with it.
  const clientStart = namedClient ?? t('yourAiStart')
  const connected = parseConnectIntent(searchParams.get('connected'))
  const checkoutCancelled = !connected && searchParams.get('notice') === 'checkout_cancelled'
  // LinkedIn, Facebook and YouTube come back needing an account picked.
  // Connections forwards that here, so the picker opens over the step and not
  // over the full app (see the forwarding effect on Connections).
  const selectParam = searchParams.get('select')
  const sessionIdParam = searchParams.get('sessionId')
  const picker =
    !connected && isPickerPlatform(selectParam) && sessionIdParam && !isPickerSessionSpent(sessionIdParam)
      ? { platform: selectParam, sessionId: sessionIdParam }
      : null
  const clientMeta = matchMcpClient(client)
  const fromConsent = searchParams.get(FROM_CONSENT_PARAM) === '1'
  // The networks they said they post on (consent page), listed first, the
  // first of them as the lead; Instagram leads otherwise.
  const picked = parseNetworks(searchParams.get(NETWORKS_PARAM))
  // A gated platform (`platforms/gated.ts`) only for the people allowed to use it.
  const offered = PLATFORMS.filter((p) => canUsePlatform(p.id, access))
  const platforms = [
    ...picked.flatMap((id) => offered.filter((p) => p.id === id)),
    ...offered.filter((p) => !picked.includes(p.id)),
  ]
  const leadId: ConnectPlatform = platforms[0]?.id ?? 'instagram'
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
  //
  // Not before the step is ready: the record is consumed as it is read, so a
  // check made for a visitor the guard then sends elsewhere is a notice nobody
  // sees (#3486).
  const abandonCheckedRef = useRef(false)
  const ready = settled && !!currentWorkspace
  useEffect(() => {
    if (!ready || abandonCheckedRef.current) return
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
      // The same device fields as the server's connect events, with the
      // assistant this step was opened for.
      ...metaConnectDeviceProps(pending.platform, browserConnectDevice(searchParams.get('client'))),
    })
    const platform = parseConnectIntent(pending.platform)
    if (!platform) return
    setAbandoned(platform)
    if (platform === 'instagram') {
      forgetInstagramConfirmed()
      setInstagramCheckOpen(true)
    }
  }, [ready, connected, selectParam, searchParams])

  // Straight from the consent page with an account already connected (the
  // consent page read "none" before the user connected one in another tab):
  // nothing to ask, so show the connected screen for that account. Only this
  // arrival: "Add another account" opens the same list on purpose.
  useEffect(() => {
    if (!fromConsent || connected || hasPicker || !settled || !user?.uid) return
    let cancelled = false
    void fetchOwnedAccounts(user)
      .then((accounts) => {
        if (cancelled) return
        const existing = accounts.find((d) => isBillableAccount(d))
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
  }, [fromConsent, connected, hasPicker, settled, user, client, router])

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

  // A view is the step in use, not its picture or its loading spinner.
  const viewTracked = useRef<string | null>(null)
  useEffect(() => {
    if (!ready) return
    const key = connected ?? 'pick'
    if (viewTracked.current === key) return
    viewTracked.current = key
    trackEvent(EVENTS.FIRST_ACCOUNT_STEP_VIEWED, {
      client_name: client,
      state: connected ? 'connected' : 'pick',
      ...(connected ? { platform: connected } : {}),
    })
  }, [ready, client, connected])

  // How many free accounts are left, owner-wide, for "N more free". Same rule
  // the picker prices with; the server is still the authority on the charge.
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)
  const [billable, setBillable] = useState<number | null>(null)
  useEffect(() => {
    if (!user?.uid || !connected) return
    let cancelled = false
    void fetchOwnedAccounts(user)
      .then((accounts) => {
        if (!cancelled) setBillable(accounts.filter((d) => isBillableAccount(d)).length)
      })
      .catch(() => {
        // error-reporting: log-only — this only words a hint; without it the
        // "more free" tag is simply not shown.
      })
    return () => {
      cancelled = true
    }
  }, [user, connected, socialAccounts.length])
  // The account list is a shared 10-second cache, read before the round trip
  // left. Re-read it once on arrival, so the card names the account just
  // connected ("Example Hours"), not the platform. The fresh read reaches
  // useSocialAccounts through onAccountsChanged.
  const workspaceIdForRead = currentWorkspace?.id
  useEffect(() => {
    if (!user || !connected || !workspaceIdForRead) return
    void fetchWorkspaceAccounts(user, workspaceIdForRead, { fresh: true }).catch(() => {
      // error-reporting: log-only — the card falls back to the platform name.
    })
  }, [user, connected, workspaceIdForRead])
  const freeLeft = billable === null ? null : includedRemaining(billable, allowance)

  // This route is outside `/workspace/<id>`, so nothing else selects one. /home
  // does on its way here, but a reload or a link straight to the step arrives
  // with none and would spin forever. Pick the last-used workspace, else
  // the first; with none at all, /home is what creates one, so go back through it.
  useEffect(() => {
    // Selecting writes the last-used workspace to the profile, so not before
    // the profile is there.
    if (!settled || loading || currentWorkspace) return
    if (workspaces.length === 0) {
      router.replace(`/home?${SETUP_PARAM}=${encodeURIComponent(client)}`)
      return
    }
    const last = workspaces.find((w) => w.id === userProfile?.lastWorkspaceId)
    void setCurrentWorkspace(last ?? workspaces[0])
  }, [settled, loading, currentWorkspace, workspaces, userProfile?.lastWorkspaceId, setCurrentWorkspace, router, client])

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

  // The connected screen names the account, so it waits for the workspace.
  // `loading` alone must not swap the step for a spinner: WorkspaceNameField
  // refreshes the list on mount, and unmounting it here would make it mount,
  // and refresh, again.
  if (connected && !currentWorkspace) return <BrandedLoading />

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

  // What the user's plan adds to the sentence under the title. Its room is
  // kept until the subscription says which, so the card does not grow.
  const planLine = subscription?.plans
    ? subscription.plans.accountLimit === null
      ? null
      : t('pick.bodyPlans', { limit: subscription.plans.accountLimit })
    : allowance === null
      ? null
      : t('pick.bodyFree', { free: allowance })

  const step = (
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
                <p className={sub}>{t('connected.body', { client: clientStart, handle })}</p>
              </div>
            </div>
            <div className="px-5 sm:px-9 pb-3">
              <WorkspaceNameField client={clientStart} />
            </div>
            <div className="px-5 sm:px-9 pb-6 flex justify-center">
              <AiHandoff
                intent={firstAccountIntent(connected)}
                client={client}
                clientId={clientMeta?.id}
                platformName={platformName}
                handle={handle}
                variant="primary"
                surface="first_account"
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
                    {/* "free" reads oddly to someone who just paid: on a paid
                        plan the same accounts are the plan's, so "included". */}
                    {subscription?.plans && subscription.plans.tier !== 'free'
                      ? t('connected.includedLeft', { count: freeLeft })
                      : t('connected.freeLeft', { count: freeLeft })}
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
                      <Bot className="w-6 h-6 text-ink" strokeWidth={1.75} />
                    )}
                  </span>
                </div>
                <div className="w-full flex flex-col items-center gap-2">
                  <p className={`${EYEBROW} text-ok`}>{t('pick.eyebrow', { client })}</p>
                  <h1 className={title}>{t('pick.title', { client })}</h1>
                  <p className={sub}>
                    {t('pick.body', { client })}{' '}
                    {/* A block of its own: added to the sentence before it, the
                        browser counts the whole paragraph as drawn again. */}
                    {planLine && <span className={`block ${ready ? '' : 'invisible'}`}>{planLine}</span>}
                  </p>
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
              {/* Instagram says it in its own panel below, with the switch first. */}
              {abandoned && abandoned !== 'instagram' && (
                <div className="px-5 sm:px-9 pb-4">
                  <p
                    role="status"
                    className="px-3.5 py-2.5 bg-band border border-rule-strong rounded-[4px] text-[12.5px] leading-[1.5] text-ink-soft"
                  >
                    {/* TikTok never sent them back: its log-in is the wall (#3547). */}
                    {abandoned === 'tiktok'
                      ? t('pick.abandonedTiktok')
                      : t('pick.abandoned', { platform: tPlatforms(`${abandoned}.name`) })}
                  </p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 px-5 sm:px-9 pb-6">
                {platforms.map(({ id, logo }) => {
                  const lead = id === leadId
                  const comingSoon = isConnectComingSoon(id, access.comingSoonExempt)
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
                    returned={abandoned === 'instagram'}
                    onContinue={() => {
                      setInstagramCheckOpen(false)
                      setAbandoned(null)
                      void startConnect('instagram')
                    }}
                    onCancel={() => {
                      setInstagramCheckOpen(false)
                      setAbandoned(null)
                    }}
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
                  surface="first_account"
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
      {ready && picker && (
        <AccountPickerModal
          platform={picker.platform}
          sessionId={picker.sessionId}
          workspaceId={currentWorkspace.id}
          onClose={() => router.replace(firstAccountPath(client))}
          onConnected={(platform) => router.replace(firstAccountPath(client, platform))}
        />
      )}
    </div>
  )

  // Until the step is ready: the card for a browser that holds a session, the
  // loader for one that does not (the guard is about to send it to sign in).
  // `first-paint-hint.ts` picks. The card keeps its place when it becomes
  // usable, so it is not drawn again.
  return (
    <>
      {!ready && (
        <div data-paint-for="signed-out">
          <BrandedLoading />
        </div>
      )}
      <div className="contents" data-paint-for={ready ? undefined : 'signed-in'} inert={!ready}>
        {step}
      </div>
    </>
  )
}

export default function FirstAccountPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <FirstAccountStep />
    </Suspense>
  )
}
