'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { Check, Loader2, SquareCheck, X } from 'lucide-react'

import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { RaisedButton } from '@/components/ui/raised-button'
import { SwappedText } from '@/components/ui/swapped-text'
import { PLATFORM_BRAND } from '@/components/socials/platform-brand'
import { cn } from '@/lib/utils'
import { useAuth } from '@/components/auth/auth-context'
import { useSubscription } from '@/hooks/use-subscription'
import { includedRemaining, newSeatsInSelection, normalizeAccountAllowance } from '@/lib/billing/account-allowance'
import { ACCOUNT_PRICE_USD } from '@/components/pricing/plan-data'
import { isBillableAccount } from '@/lib/socials/billable-account'
import { ApiResponseError, apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { activation, trackFlowFailure } from '@/lib/analytics'
import { FIELD_LABEL, GROUP_LABEL, META_TEXT } from '@/components/ui/text-styles'
import { fetchOwnedAccounts, fetchWorkspaceAccounts } from '@/lib/socials/workspace-accounts-client'
import { markPickerSessionSpent } from '@/lib/connections/pending-picker'
import { resolveGonePickerSession } from '@/lib/connections/gone-picker-session'
import { accountLimitReason, billingHref, recommendedPlan } from '@/lib/billing/billing-link'
import { additionsOverRoom, initialRoomSelection } from '@/lib/connections/picker-room-selection'
import { Link } from '@/i18n/routing'

/**
 * Which accounts to connect, asked where the accounts live.
 *
 * This was a route — `/workspace/[id]/socials/[platform]/select` — that the
 * OAuth callback redirected to. Nothing about it needed to be one: it is driven
 * entirely by a `sessionId` query param and fetches everything from
 * `/api/socials/<platform>/accounts`. What being a route cost was context.
 * Every way out of it (cancel, an empty result, a failed load, a bad session)
 * did `router.push('/analytics')`, so backing out of "which LinkedIn pages do
 * you want" landed you on a chart. As a modal over Connections, cancelling is
 * just closing, and you are already where you were going.
 *
 * Built on the shell `upload-media-modal` established, because it is the same
 * problem: a scrolling list of things to tick, a count and a consequence in the
 * footer. The scroll is confined to the body, so the footer — which carries the
 * price — is never below the fold.
 */

export type PickerPlatform = 'youtube' | 'facebook' | 'linkedin' | 'google_business'

export const PICKER_PLATFORMS: readonly PickerPlatform[] = ['youtube', 'facebook', 'linkedin', 'google_business']

export function isPickerPlatform(value: string | null): value is PickerPlatform {
  return value !== null && (PICKER_PLATFORMS as readonly string[]).includes(value)
}

type AccountType = 'personal' | 'organization' | 'page'

interface PickerAccount {
  id: string
  name: string
  handle?: string
  type: AccountType
  profileImageUrl?: string | null
  isConnected?: boolean
}

/** A hung request must not leave the modal on its spinner with no way out. */
const ACCOUNTS_FETCH_TIMEOUT_MS = 20_000

/** Only LinkedIn returns two kinds of account, so only it gets sections. */
const HAS_ACCOUNT_TYPES: Record<PickerPlatform, boolean> = {
  linkedin: true,
  youtube: false,
  facebook: false,
  google_business: false,
}

function AccountRow({
  account,
  selected,
  logo,
  typeLabel,
  connectedLabel,
  onToggle,
}: {
  account: PickerAccount
  selected: boolean
  logo: string
  typeLabel: string
  connectedLabel: string
  onToggle: (id: string) => void
}) {
  const connected = account.isConnected ?? false
  const meta = [typeLabel, account.handle].filter(Boolean).join(' · ')

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={connected || selected}
      disabled={connected}
      onClick={() => onToggle(account.id)}
      className={cn(
        'group flex w-full items-center gap-[11px] rounded-[4px] border-[1.5px] bg-paper px-3.5 py-3 text-left transition-colors',
        connected
          ? 'cursor-default border-[#D8D3C9] bg-band'
          : selected
            ? 'border-flame'
            : 'border-[#D8D3C9] hover:border-ink'
      )}
    >
      {/* The account's own avatar when it has one, the platform mark when it
          does not — the same 30px tile the connected-accounts list draws. */}
      <span className="relative w-[30px] h-[30px] shrink-0 flex items-center justify-center overflow-hidden bg-band border border-[#D8D3C9] rounded-[4px]">
        {account.profileImageUrl ? (
          <Image src={account.profileImageUrl} alt="" fill className="object-cover" unoptimized />
        ) : (
          <Image
            src={logo}
            alt=""
            width={15}
            height={15}
            className="object-contain w-[15px] h-[15px]"
            unoptimized
          />
        )}
      </span>

      <span className="flex min-w-0 flex-col gap-px">
        <span
          className={cn(
            'font-sans text-[14px] font-semibold truncate',
            connected ? 'text-ink-soft' : 'text-ink'
          )}
        >
          {account.name}
        </span>
        <span className="font-mono text-[11px] text-ink-muted truncate">
          {connected ? connectedLabel : meta}
        </span>
      </span>

      {/* Same 16px box in every state, so ticking a row does not reflow it. */}
      <span
        className={cn(
          'ml-auto flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] border-[1.5px] transition-colors',
          connected
            ? 'border-[#8C857D] bg-[#8C857D]'
            : selected
              ? 'border-flame bg-flame'
              : 'border-[#D8D3C9] bg-white group-hover:border-ink'
        )}
      >
        {(connected || selected) && <Check className={cn('h-2.5 w-2.5', connected ? 'text-white' : 'text-ink')} strokeWidth={3} />}
      </span>
    </button>
  )
}

export function AccountPickerModal({
  platform,
  sessionId,
  workspaceId,
  onClose,
  onConnected,
}: {
  platform: PickerPlatform
  sessionId: string
  /** Where the connect lands; read when the session is gone, to tell spent from failed. */
  workspaceId: string
  /** Dismissed without connecting. */
  onClose: () => void
  /** Connected. The caller clears the URL params and refreshes its list. */
  onConnected: (platform: PickerPlatform) => void
}) {
  const t = useTranslations('socials.picker')
  const tPlatform = useTranslations(`onboardingSocials.platforms.${platform}`)
  const { user } = useAuth()
  const { subscription, loading: subscriptionLoading } = useSubscription()
  const brand = PLATFORM_BRAND[platform]

  const [accounts, setAccounts] = useState<PickerAccount[] | null>(null)
  /** Null until the user ticks something; until then the default below applies. */
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [saving, setSaving] = useState(false)
  /**
   * On a plan with a hard account limit, how many more accounts it takes
   * (every picker platform's accounts route returns it, #3452). Only that many
   * start ticked, the room is stated before Connect, and a selection past it is
   * explained here instead of sent to a 403. Null: no wall (per-account
   * billing, Agency, unlimited).
   */
  const [slotsLeft, setSlotsLeft] = useState<number | null>(null)
  /** Accounts already paid for here: ticking one is a reconnect and takes no slot. */
  const [paidIds, setPaidIds] = useState<ReadonlySet<string>>(new Set())
  const fetchedRef = useRef<string | null>(null)

  const isUsageBilled = subscription?.billingModel === 'usage'
  /**
   * A card is already on file, so this selection will NOT go to Stripe.
   *
   * The two questions the footer asks are different and were conflated: "does
   * this cost money" decides whether to state a price, "is there a card" decides
   * whether a payment step is coming. A subscribed user past the allowance was
   * told "Continue to payment" and then watched four accounts connect with no
   * payment step at all — `resolveSelectionBilling` adds the seats to the
   * existing subscription and prorates onto the next invoice, which is the
   * frictionless path the pricing model was sold on. The charge was right; the
   * button lied about how it would arrive.
   */
  const hasCardOnFile = subscription?.hasAccountSubscription === true

  /**
   * Accounts already paid for, across every workspace. The allowance is per
   * USER, so a second platform starts where the first left off.
   *
   * Counted with `isBillableAccount`, which is what the server counts. The
   * previous query counted `isActive` instead, and those two disagree about an
   * account whose token has died — still billable, not active — so the price
   * quoted here could come in under the invoice.
   */
  const [paidCount, setPaidCount] = useState(0)
  /** This platform's already-billable account ids: reselecting one is a free reconnect. */
  const [billableIds, setBillableIds] = useState<ReadonlySet<string>>(new Set())
  /** Whether `paidCount` is an answer yet, so the first selection can wait for it. */
  const [paidCountKnown, setPaidCountKnown] = useState(false)
  useEffect(() => {
    if (!user?.uid || !isUsageBilled) return
    let cancelled = false
    void (async () => {
      try {
        const owned = await fetchOwnedAccounts(user)
        if (cancelled) return
        const billable = owned.filter((account) => isBillableAccount(account))
        setPaidCount(billable.length)
        setBillableIds(
          new Set(
            billable
              .filter((account) => account.platform === platform)
              .map((account) => String(account.accountId))
          )
        )
      } catch (error) {
        // error-reporting: log-only — this only drives a price hint and the
        // server is the authority. A failure shows the conservative figure
        // rather than blocking the picker.
        console.error('Could not count billable accounts:', error)
      } finally {
        if (!cancelled) setPaidCountKnown(true)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [user?.uid, isUsageBilled, platform])

  // This user's allowance, not the default. A comp reads as unlimited here and
  // `includedRemaining` returns Infinity, so `billedCount` floors at 0 and no
  // price or checkout is ever offered.
  const allowance = normalizeAccountAllowance(subscription?.accountAllowance)
  const remaining = includedRemaining(paidCount, allowance)

  /**
   * The first selection, made once the price of it is known.
   *
   * Everything not already connected used to start ticked, on the reasoning
   * that the user had just approved exactly these on the platform's consent
   * screen. But LinkedIn returns a personal profile AND every page the person
   * administers from one consent, and a single "Connect selected" then spent
   * the whole free allowance before they had seen what it was. A new
   * user did exactly that, found every other platform priced, and disconnected
   * everything.
   *
   * So only what fits in the remaining free accounts starts ticked. The rest
   * are one click away, with the price on screen before that click.
   */
  const defaultSelection = (() => {
    if (accounts === null) return new Set<string>()
    // Wait for the model and the count: pre-selecting on a guess would tick
    // accounts the footer then prices.
    if (subscriptionLoading || (isUsageBilled && !paidCountKnown)) return new Set<string>()
    const unconnected = accounts.filter((a) => !a.isConnected).map((a) => a.id)
    if (!isUsageBilled) return initialRoomSelection(unconnected, { slotsLeft, paidIds })
    // An account being reconnected is already paid for, so it is ticked
    // without spending a free slot.
    const reconnects = unconnected.filter((id) => billableIds.has(id))
    const fresh = unconnected.filter((id) => !billableIds.has(id)).slice(0, remaining)
    return new Set([...reconnects, ...fresh])
  })()
  const selected = picked ?? defaultSelection
  const billedCount = isUsageBilled ? newSeatsInSelection(selected, billableIds, remaining) : 0
  /** Stripe appears only when there is something to charge and nothing to charge it to. */
  const goesToCheckout = billedCount > 0 && !hasCardOnFile
  /**
   * How many ticked additions the plan has no room for. Past zero, Connect is
   * off and the picker says why: sending it would only be refused.
   */
  const overLimit = isUsageBilled ? 0 : additionsOverRoom(selected, { slotsLeft, paidIds })
  /**
   * The way out of the limit: the plan page, on the smallest plan that holds
   * everything ticked (plans users only; a legacy plan has nothing to link).
   */
  const plans = subscription?.billingModel === 'plans' ? (subscription.plans ?? null) : null
  const upgradeHref = (() => {
    if (!plans || overLimit === 0) return null
    const reason = accountLimitReason(plans.tier, plans.trialPlan)
    const wanted = plans.accountsUsed + plans.accountsPaused + (slotsLeft ?? 0) + overLimit
    return billingHref({ plan: recommendedPlan(reason, wanted, plans.tier, plans.trialPlan), reason })
  })()

  const accountLabelPlural = tPlatform('accountLabelPlural').toLowerCase()

  const loadAccounts = useCallback(async () => {
    if (!user) return

    // Without a deadline a hung request leaves the modal on its spinner with no
    // error and no way out.
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), ACCOUNTS_FETCH_TIMEOUT_MS)

    try {
      const token = await user.getIdToken()
      const response = await fetch(`/api/socials/${platform}/accounts?sessionId=${sessionId}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: controller.signal,
      })
      // The session is gone, spent or expired. "Connect again" is right only
      // when the connect it came from did not land (#3607).
      if (response.status === 404) {
        const outcome = await resolveGonePickerSession({
          platform,
          sessionId,
          readAccounts: async () => (await fetchWorkspaceAccounts(user, workspaceId)).accounts,
        })
        if (outcome === 'expired') {
          trackFlowFailure('social_connect', 'accounts_fetch_failed', { platform, sessionId, status: 404 })
          toast.error(t('errors.sessionMissing'))
        }
        onClose()
        return
      }
      if (!response.ok) throw new Error(`Failed to fetch account data (${response.status})`)

      const data = await response.json()
      const connectedIds = new Set(
        (data.connectedAccountIds || []).map((id: string | number) => String(id))
      )
      const rows: PickerAccount[] = (data.accounts || []).map((account: PickerAccount) => ({
        ...account,
        id: String(account.id),
        isConnected: connectedIds.has(String(account.id)),
      }))

      setSlotsLeft(typeof data.slotsLeft === 'number' ? data.slotsLeft : null)
      setPaidIds(
        new Set(Array.isArray(data.paidAccountIds) ? data.paidAccountIds.map((id: string | number) => String(id)) : [])
      )
      setAccounts(rows)
    } catch (error) {
      // error-reporting: log-only — `trackFlowFailure` below is the product
      // event for this, and an abort is usually the user closing the modal.
      const timedOut = error instanceof Error && error.name === 'AbortError'
      console.error('Error fetching account data:', error)
      trackFlowFailure(
        'social_connect',
        timedOut ? 'accounts_fetch_timeout' : 'accounts_fetch_failed',
        { platform, sessionId }
      )
      toast.error(t('errors.loadFailed', { accounts: accountLabelPlural }))
      onClose()
    } finally {
      clearTimeout(timeout)
    }
  }, [user, platform, sessionId, workspaceId, t, accountLabelPlural, onClose])


  useEffect(() => {
    if (!user) return
    // Once per session id, however often this effect re-runs.
    if (fetchedRef.current === sessionId) return
    fetchedRef.current = sessionId
    void loadAccounts()
  }, [user, sessionId, loadAccounts])

  const toggle = (id: string) => {
    setPicked((current) => {
      const next = new Set(current ?? defaultSelection)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleConnect = async () => {
    // Past the plan's room the select route can only refuse; the notice above
    // the footer already says what to do instead.
    if (selected.size === 0 || overLimit > 0 || !user) return

    try {
      setSaving(true)
      const token = await user.getIdToken()
      const response = await fetch(`/api/socials/${platform}/select`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sessionId, selectedAccountIds: Array.from(selected) }),
      })

      // 402: the selection is past the included accounts, so it is a purchase.
      // Go to the paywall dialog (no card on file) or Checkout rather than
      // showing an error — the user picked these deliberately and is being
      // asked to pay, not refused.
      if (response.status === 402) {
        // error-reporting: log-only — an unparseable 402 body falls through to
        // the refusal below, which does report.
        const body = (await response.json().catch(() => null)) as {
          paywallUrl?: string | null
          checkoutUrl?: string | null
        } | null
        const next = body?.paywallUrl ?? body?.checkoutUrl
        if (next) {
          window.location.href = next
          return
        }
      }

      if (!response.ok) {
        // Not `(await response.json()).error`: a non-OK response is not
        // guaranteed to be JSON, and a bare `.json()` on an HTML error page put
        // `Unexpected token '<'` in front of the user instead of a reason.
        // 404: the session document is gone, spent or expired; no retry on it
        // can work, so it must not reopen either.
        if (response.status === 404) markPickerSessionSpent(sessionId)
        throw await apiResponseError(response, t('errors.saveFailed'))
      }

      markPickerSessionSpent(sessionId)
      onConnected(platform)
    } catch (error) {
      reportClientFailure(error, 'account_picker_modal.connect')
      trackFlowFailure('social_connect', 'select_save_failed', {
        platform,
        sessionId,
        selectedCount: selected.size,
        ...(error instanceof ApiResponseError && error.code ? { refusalCode: error.code } : {}),
      })
      // Only a verdict our own API returned is fit to show. Anything else is a
      // network failure or a bug here, and its `message` is written for us.
      toast.error(error instanceof ApiResponseError ? error.message : t('errors.saveFailed'))
    } finally {
      setSaving(false)
    }
  }

  const typeLabel = (account: PickerAccount) => {
    if (platform === 'linkedin') {
      return account.type === 'personal' ? t('typePersonal') : t('typeOrganization')
    }
    if (platform === 'google_business') return t('typeLocation')
    return platform === 'youtube' ? t('typeChannel') : t('typePage')
  }

  const sections = useMemo(() => {
    if (!accounts) return []
    if (!HAS_ACCOUNT_TYPES[platform]) {
      return [{ key: 'all', title: brand.name, rows: accounts }]
    }
    return [
      {
        key: 'personal',
        title: t('sectionPersonal'),
        rows: accounts.filter((a) => a.type === 'personal'),
      },
      {
        key: 'organizations',
        title: t('sectionOrganizations'),
        rows: accounts.filter((a) => a.type === 'organization'),
      },
    ].filter((section) => section.rows.length > 0)
  }, [accounts, platform, brand.name, t])

  const empty = accounts !== null && accounts.length === 0

  /**
   * Every way the user closes the picker without connecting, counted. Not the
   * load-failure path, which closes on the user's behalf and reports itself.
   */
  const dismiss = (reason: 'close_button' | 'cancel' | 'escape_or_overlay') => {
    activation.socialPickerDismissed({
      reason,
      platform,
      selected_count: selected.size,
      account_count: accounts?.length ?? null,
    })
    onClose()
  }

  return (
    <Dialog open onOpenChange={(next) => !saving && !next && dismiss('escape_or_overlay')}>
      <DialogContent
        className={cn(
          // Height follows the list rather than being fixed: a short list in
          // `upload-media-modal`'s fixed 684px would leave an empty panel. The
          // cap plus the scrolling body handles a long list, such as a
          // Facebook consent that returns many pages.
          'w-[94vw] sm:max-w-[560px] max-h-[min(640px,88vh)] p-0 gap-0 flex flex-col',
          'bg-paper border-[1.5px] border-ink rounded-[4px]',
          'shadow-[0_6px_0_0_theme(colors.lift)] overflow-hidden',
          // DialogContent appends its own floating close button; the design
          // puts one in the header instead.
          '[&>button:last-child]:hidden'
        )}
      >
        {/* Header */}
        <div className="shrink-0 flex items-start justify-between gap-5 px-[22px] py-[17px] border-b-[1.5px] border-ink">
          <div className="flex min-w-0 flex-col items-start gap-[7px]">
            <span className="flex items-center gap-[7px]">
              <Image
                src={brand.logo}
                alt=""
                width={13}
                height={13}
                className="object-contain w-[13px] h-[13px]"
                unoptimized
              />
              <span className={FIELD_LABEL}>
                {brand.name}
              </span>
            </span>
            <DialogTitle className="font-ibm-plex text-[20px] font-bold leading-none text-ink truncate">
              {t('title', { platform: brand.name })}
            </DialogTitle>
            <DialogDescription className="font-sans text-[12.5px] text-ink-soft">
              {slotsLeft !== null
                ? t('slotsLeft', { count: slotsLeft })
                : platform === 'youtube'
                  ? t('subtitleYoutube')
                  : t('subtitle')}
            </DialogDescription>
          </div>
          <button
            type="button"
            onClick={() => dismiss('close_button')}
            disabled={saving}
            aria-label={t('close')}
            className="w-8 h-8 shrink-0 flex items-center justify-center bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] text-[#8C857D] hover:border-ink hover:text-ink transition-colors disabled:opacity-50"
          >
            <X className="w-[15px] h-[15px]" />
          </button>
        </div>

        {/* Scroll region */}
        <div className="flex-1 min-h-0 overflow-auto px-[22px] pt-[18px] pb-5">
          {accounts === null ? (
            <div className="flex h-full items-center justify-center gap-2.5">
              <Loader2 className="w-4 h-4 animate-spin text-[#8C857D]" />
              <span className="font-sans text-[13px] text-ink-soft">
                {t('loading', { accounts: accountLabelPlural })}
              </span>
            </div>
          ) : empty ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
              <span className="font-ibm-plex text-[15px] font-bold text-ink">
                {tPlatform('noAccountsTitle')}
              </span>
              <p className="max-w-[380px] font-sans text-[13px] text-ink-muted leading-relaxed">
                {tPlatform('noAccountsMessage')}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {sections.map((section) => (
                <div key={section.key} className="flex flex-col gap-2.5">
                  <div className="flex items-baseline gap-2">
                    <span className={GROUP_LABEL}>
                      {section.title}
                    </span>
                    <span className={META_TEXT}>
                      {t('found', { count: section.rows.length })}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {section.rows.map((account) => (
                      <AccountRow
                        key={account.id}
                        account={account}
                        selected={selected.has(account.id)}
                        logo={brand.logo}
                        typeLabel={typeLabel(account)}
                        connectedLabel={t('alreadyConnected')}
                        onToggle={toggle}
                      />
                    ))}
                  </div>
                </div>
              ))}

              <p className="font-sans text-[11.5px] leading-[17px] text-ink-muted">
                {t(`tips.${platform}`)}
              </p>

              {/* The allowance, stated before the choice rather than totalled in
                  the footer after it. Only where there is a price to state: a
                  comp and a legacy plan have none. */}
              {isUsageBilled && allowance !== null && (
                <p className="rounded-[4px] border-[1.5px] border-[#D8D3C9] bg-band px-3 py-2.5 font-sans text-[12px] leading-[17px] text-ink-soft">
                  {remaining > 0
                    ? t('allowanceRemaining', {
                        free: allowance,
                        remaining,
                        price: ACCOUNT_PRICE_USD,
                      })
                    : t('allowanceSpent', { free: allowance, price: ACCOUNT_PRICE_USD })}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Ticked past the plan's room: said next to Connect, with the way
            out, rather than as a refusal after it. Outside the scroll region
            so a long list of pages cannot push it out of sight. */}
        {overLimit > 0 && slotsLeft !== null && (
          <p
            role="status"
            className="shrink-0 px-[22px] py-2.5 bg-paper border-t-[1.5px] border-flame font-sans text-[12px] leading-[17px] text-ink"
          >
            <SwappedText>{t('overLimit', { room: slotsLeft, over: overLimit })}</SwappedText>
            {upgradeHref && (
              <>
                {' '}
                <Link href={upgradeHref} className="font-semibold underline underline-offset-2">
                  {t('seePlans')}
                </Link>
              </>
            )}
          </p>
        )}

        {/* Footer. Priced HERE, where the quantity is chosen, rather than sprung
            on a Stripe card form afterwards — this is the only screen where the
            number is the user's to change. */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-4 px-[22px] py-[15px] bg-band border-t-[1.5px] border-ink">
          <div className="flex min-w-0 items-center gap-[9px]">
            <SquareCheck
              className={cn(
                'w-[15px] h-[15px] shrink-0',
                selected.size > 0 ? 'text-flame' : 'text-[#8C857D]'
              )}
            />
            <span className="font-sans text-[13px] font-semibold text-ink whitespace-nowrap">
              <SwappedText>{t('selectedCount', { count: selected.size })}</SwappedText>
            </span>
            {isUsageBilled && selected.size > 0 && (
              <span className="font-sans text-[12.5px] text-ink-muted truncate">
                <SwappedText>
                  {billedCount === 0
                    ? t('priceIncluded')
                    : `${t('priceTotal', { total: billedCount * ACCOUNT_PRICE_USD })} · ${
                        hasCardOnFile
                          ? t('priceOnSubscription', {
                              billed: billedCount,
                              allowance: allowance ?? 0,
                              each: ACCOUNT_PRICE_USD,
                            })
                          : t('priceBilled', {
                              billed: billedCount,
                              allowance: allowance ?? 0,
                              each: ACCOUNT_PRICE_USD,
                            })
                      }`}
                </SwappedText>
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <RaisedButton
              onClick={() => dismiss('cancel')}
              disabled={saving}
              className="px-[17px] py-[11px] rounded-[4px] font-sans text-[13px] font-semibold"
            >
              {t('cancel')}
            </RaisedButton>
            <RaisedButton
              variant="primary"
              onClick={handleConnect}
              disabled={saving || selected.size === 0 || overLimit > 0}
              className="gap-2 px-[18px] py-[11px] rounded-[4px] font-sans text-[13px] font-semibold"
            >
              <SwappedText>{saving ? t('connecting') : goesToCheckout ? t('continueToPayment') : t('connect')}</SwappedText>
              {saving && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />}
            </RaisedButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
