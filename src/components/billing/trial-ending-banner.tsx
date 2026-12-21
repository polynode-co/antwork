'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Clock, Info, X } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { PAID_PLAN_NAMES, PLANS, parsePaidPlan, publicPlanId } from '@/lib/billing/entitlements'
import { billingHref } from '@/lib/billing/billing-link'
import { planPrice } from '@/lib/billing/currency'
import { monthlyOfferPrice } from '@/lib/billing/trial-end-offer'
import { money, usd } from '@/lib/billing/plan-copy-vars'
import { TRIAL_PRICE_COPY_FLAG, trialPriceCopyOn, useTrialPriceCopy } from '@/lib/billing/trial-price-copy'
import { useSubscriptionContext } from '@/contexts/subscription-context'
import { useDisplayCurrency } from '@/components/pricing/use-display-currency'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { EVENTS } from '@/lib/events'
import { ReviewBonusCard, type ReviewOfferData } from '@/components/billing/review-bonus-card'
import type { User } from 'firebase/auth'

export interface TrialBannerData {
  /** A trial's end, or a paid plan the user cancelled (#3399): both drop to Free the same way. */
  kind?: 'trial' | 'plan'
  endsAt: string
  planId: string
  planName: string
  showBanner: boolean
  postsToDrafts?: number
  postsOverCap?: number
  postsOnPausedAccounts?: number
  postsKept?: number
  accountsToPause?: number
  /** The review bonus, inside a trial while the user is eligible (`billing/review-bonus.ts`). */
  reviewOffer?: ReviewOfferData | null
  /** The first month off, in the trial's last 2 days (`billing/trial-end-offer.ts`). */
  monthlyOffer?: TrialOfferData | null
}

/**
 * The trial's first month off (`billing/trial-end-offer.ts`), from 2 days
 * before the trial ends to 48 hours after: its percentage, deadline, the
 * plan quoted, and the yearly offer alongside (`null`: the yearly list price;
 * `yearlyKind: 'trial_end'` when it is the trial-end first year off).
 */
export interface TrialOfferData {
  percentOff: number
  endsAt: string
  planId: string
  yearlyPercentOff: number | null
  yearlyKind?: 'founding' | 'black_friday' | 'holiday' | 'launch' | 'trial_end' | null
}

/** After the trial (#3234) or a cancelled plan (#3399): what Free keeps, from `/api/billing/trial-status`'s `ended`. */
export interface TrialEndedData {
  kind?: 'trial' | 'plan'
  endedAt: string
  planName: string
  freeAccounts: number
  accountsActive: number
  accountsPaused: number
  postsUsed: number
  postsLimit: number | null
  postsResetAt: string | null
  /** The first month off a monthly plan, up to 48 hours after the trial (`trial-end-offer.ts`). */
  monthlyOffer?: TrialOfferData | null
}

interface TrialStatusData {
  trial: TrialBannerData | null
  ended: TrialEndedData | null
}

/** One read per ten minutes per tab: the counts move only when the user schedules. */
const CACHE_MS = 10 * 60_000
const cacheKey = (uid: string) => `antwork:trial-banner:${uid}`
const dismissKey = (uid: string, endsAt: string) => `antwork:trial-banner-dismissed:${uid}:${endsAt}`
const CONNECTED_KEY = 'antwork:account-connected-at'
const CONNECTED_EVENT = 'antwork:account-connected'
/** The announcing reader found a connect the end will pause: bring a dismissed banner back. */
const UNDISMISS_EVENT = 'antwork:trial-banner-undismiss'

/**
 * An account was just connected: the banner recounts instead of reading its
 * cache, and says so if the trial's end now pauses more accounts. Stored as
 * well as dispatched, because after an OAuth redirect the page's effect runs
 * before the layout's banner is listening.
 */
export function noteAccountConnected(): void {
  try {
    window.sessionStorage.setItem(CONNECTED_KEY, String(Date.now()))
  } catch {
    // error-reporting: log-only — storage blocked; the event below still reaches a mounted banner.
  }
  window.dispatchEvent(new Event(CONNECTED_EVENT))
}

/**
 * The trial's end moved (the review bonus): the next read refetches instead
 * of serving the cached countdown, and a mounted banner reloads now.
 */
export function clearTrialStatusCache(uid: string): void {
  try {
    window.sessionStorage.removeItem(cacheKey(uid))
  } catch {
    // error-reporting: log-only — storage blocked; the cache expires in ten minutes.
  }
  window.dispatchEvent(new Event(CONNECTED_EVENT))
}

function connectedAt(): number {
  try {
    return Number(window.sessionStorage.getItem(CONNECTED_KEY) ?? 0)
  } catch {
    // error-reporting: log-only — storage blocked; no connect is known.
    return 0
  }
}

/** Whether the countdown ending at `endsAt` was dismissed in this tab; `null` when storage is blocked. */
function readDismissed(uid: string, endsAt: string): boolean | null {
  try {
    return window.sessionStorage.getItem(dismissKey(uid, endsAt)) === '1'
  } catch {
    // error-reporting: log-only — storage blocked; the banner shows.
    return null
  }
}

/** This tab's cached read, and whether it is still fresh (ten minutes, and no connect since). */
function readCachedTrialStatus(uid: string): { data: TrialStatusData; fresh: boolean } | null {
  try {
    const cached = window.sessionStorage.getItem(cacheKey(uid))
    if (!cached) return null
    const { at, trial, ended } = JSON.parse(cached) as {
      at: number
      trial: TrialBannerData | null
      ended?: TrialEndedData | null
    }
    // A connect after the cache was written makes it stale.
    return { data: { trial, ended: ended ?? null }, fresh: Date.now() - at < CACHE_MS && connectedAt() <= at }
  } catch {
    // error-reporting: log-only — storage blocked or a stale shape; the caller fetches.
    return null
  }
}

/** `/api/billing/trial-status`, or `null` when it did not answer 2xx. */
async function fetchTrialStatus(user: User): Promise<TrialStatusData | null> {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  const res = await fetch(`/api/billing/trial-status?tz=${encodeURIComponent(tz)}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  })
  if (!res.ok) return null
  const { trial, ended = null } = (await res.json()) as {
    trial: TrialBannerData | null
    ended?: TrialEndedData | null
  }
  return { trial, ended }
}

/**
 * The read started as soon as the user is known (`prefetchTrialStatus`, from
 * the signed-in app's shell), before the workspace layout and its banner
 * mount. Kept in memory, not in the tab's cache, so the banner's first load
 * treats it as its own fetch: the "connected an account the end will pause"
 * comparison against the cache is unchanged. Used for the first load within
 * `HEAD_START_MS`; a reload after a connect asks again.
 */
const HEAD_START_MS = 10_000
let headStart: { uid: string; at: number; promise: Promise<void>; value?: TrialStatusData | null } | null = null

function liveHeadStart(uid: string) {
  return headStart && headStart.uid === uid && Date.now() - headStart.at < HEAD_START_MS ? headStart : null
}

export function prefetchTrialStatus(user: User): void {
  if (liveHeadStart(user.uid) || readCachedTrialStatus(user.uid)?.fresh) return
  const entry: NonNullable<typeof headStart> = { uid: user.uid, at: Date.now(), promise: Promise.resolve() }
  entry.promise = fetchTrialStatus(user).then(
    (value) => {
      entry.value = value
    },
    () => {
      // error-reporting: log-only — a head start only; the banner fetches on its own and is a reminder either way.
      entry.value = null
    }
  )
  headStart = entry
}

/** The early read's answer, if it has arrived. */
function headStartValue(uid: string): TrialStatusData | null {
  return liveHeadStart(uid)?.value ?? null
}

/** The early read's answer for a first load, or the banner's own read when there is none or it failed. */
async function firstTrialStatus(user: User): Promise<TrialStatusData | null> {
  const live = liveHeadStart(user.uid)
  if (live) {
    await live.promise
    if (live.value) return live.value
  }
  return fetchTrialStatus(user)
}

/** Settles once the early read has answered (at once when there is none): what the workspace layout waits on. */
export function whenTrialStatusReady(uid: string): Promise<void> {
  return liveHeadStart(uid)?.promise ?? Promise.resolve()
}

/** The end to the minute, on this browser's clock. */
export function formatTrialEnd(endsAt: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-US', {
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(endsAt))
}

/**
 * The trial's end and what it does to this user's queue, from
 * `/api/billing/trial-status` (cached ten minutes per tab). `announce` makes
 * this the reader that says, in a toast, when a fresh connect adds an account
 * the end will pause: the banner does; the plan box on Plan & billing, which
 * shows the same facts, does not, so the toast is never said twice.
 */
export function useTrialEnding({ announce }: { announce: boolean }): TrialBannerData | null {
  return useTrialStatus({ announce }).trial
}

/** The trial's countdown and, after it, what Free keeps: one read for both. */
function useTrialStatus({ announce }: { announce: boolean }): TrialStatusData {
  const t = useTranslations('plans.trialBanner')
  const locale = useLocale()
  const { user } = useAuth()
  // The first render starts from what is already known (this tab's cache, or
  // the read started early, `prefetchTrialStatus`), so the banner and the
  // review card are in the page's first frame instead of pushing it down after.
  // Only rendered in the browser (the workspace layout waits for `mounted`).
  const [data, setData] = useState<TrialStatusData>(() => {
    if (!user || typeof window === 'undefined') return { trial: null, ended: null }
    return readCachedTrialStatus(user.uid)?.data ?? headStartValue(user.uid) ?? { trial: null, ended: null }
  })

  useEffect(() => {
    if (!user) return
    let cancelled = false
    const load = async (event?: Event) => {
      let previous: TrialBannerData | null = null
      const cached = readCachedTrialStatus(user.uid)
      if (cached) {
        previous = cached.data.trial
        if (cached.fresh) {
          if (!cancelled) setData(cached.data)
          return
        }
      }
      try {
        // The read started early answers the first load; a reload after a
        // connect (`event`) always asks again.
        const answer = event ? await fetchTrialStatus(user) : await firstTrialStatus(user)
        if (!answer) return
        const { trial, ended } = answer
        if (cancelled) return
        setData({ trial, ended })
        // Connected an account the trial's end will pause: say it now, at the
        // moment it happened, and bring back a banner they had dismissed.
        const before = previous?.accountsToPause ?? 0
        const after = trial?.accountsToPause ?? 0
        if (announce && trial?.showBanner && connectedAt() > 0 && after > before) {
          window.dispatchEvent(new Event(UNDISMISS_EVENT))
          toast.warning(
            t('connectPause', { count: after, when: formatTrialEnd(trial.endsAt, locale), plan: trial.planName })
          )
        }
        try {
          window.sessionStorage.setItem(cacheKey(user.uid), JSON.stringify({ at: Date.now(), trial, ended }))
          if (announce) window.sessionStorage.removeItem(CONNECTED_KEY)
        } catch {
          // error-reporting: log-only — storage blocked; the banner refetches next page.
        }
      } catch {
        // error-reporting: log-only — the banner is a reminder; the email carries the same facts.
      }
    }
    void load()
    window.addEventListener(CONNECTED_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(CONNECTED_EVENT, load)
    }
  }, [user, t, locale, announce])
  return data
}

/** The countdown's first sentence: the trial's end, or the cancelled plan's. */
export function useTrialTitle(): (data: TrialBannerData) => string {
  const t = useTranslations('plans.trialBanner')
  const locale = useLocale()
  return (data) =>
    t(data.kind === 'plan' ? 'titlePlan' : 'title', { plan: data.planName, when: formatTrialEnd(data.endsAt, locale) })
}

/** What the end does, in one sentence: posts back to drafts, accounts paused, or the move to Free. */
export function useTrialConsequence(): (data: TrialBannerData) => string {
  const t = useTranslations('plans.trialBanner')
  // `trial-price-copy`: the move to Free also says what stops (analytics).
  const priceCopy = useTrialPriceCopy()
  return (data) => {
    const posts = data.postsToDrafts ?? 0
    const accounts = data.accountsToPause ?? 0
    return posts > 0
      ? data.kind === 'plan'
        ? t('postsPlan', { count: posts, kept: data.postsKept ?? 0, plan: data.planName })
        : t('posts', { count: posts, kept: data.postsKept ?? 0 })
      : accounts > 0
        ? t('accounts', { count: accounts })
        : t(priceCopy && !PLANS.free.analytics ? 'freeNoAnalytics' : 'free', {
            accounts: PLANS.free.accounts,
            posts: PLANS.free.postsPerMonth ?? 0,
          })
  }
}

const DAY_MS = 86_400_000

/** Whole days until the end, counting a part-day as one: what `trial_banner_viewed` carries. */
export function trialDaysLeft(endsAt: string, nowMs: number): number {
  return Math.max(0, Math.ceil((Date.parse(endsAt) - nowMs) / DAY_MS))
}

const viewedKey = (uid: string, endsAt: string) => `antwork:trial-banner-viewed:${uid}:${endsAt}`

/**
 * `trial_banner_viewed`, once per trial end per tab session (the banner
 * mounts on every workspace page), so the `trial-price-copy` arms can be
 * compared on how many who saw it went on to keep the plan. Sent once the
 * flags have loaded, so `price_copy` (and PostHog's own
 * `$feature/trial-price-copy`) is the arm the person actually saw.
 */
function useTrialBannerViewed(uid: string | undefined, data: TrialBannerData | null, visible: boolean) {
  const endsAt = data?.endsAt
  const kind = data?.kind ?? 'trial'
  const planId = data?.planId
  useEffect(() => {
    if (!uid || !endsAt || !visible) return
    const key = viewedKey(uid, endsAt)
    try {
      if (window.sessionStorage.getItem(key) === '1') return
    } catch {
      // error-reporting: log-only — storage blocked; the event may repeat on the next page.
    }
    let sent = false
    let stopFlags: (() => void) | undefined
    const stopWaiting = whenPostHogReady((posthog) => {
      stopFlags = posthog.onFeatureFlags(() => {
        if (sent) return
        sent = true
        try {
          window.sessionStorage.setItem(key, '1')
        } catch {
          // error-reporting: log-only — storage blocked; the event may repeat on the next page.
        }
        posthog.capture(EVENTS.TRIAL_BANNER_VIEWED, {
          days_left: trialDaysLeft(endsAt, Date.now()),
          kind,
          plan: planId,
          price_copy: trialPriceCopyOn(posthog.getFeatureFlag(TRIAL_PRICE_COPY_FLAG)),
        })
      })
    })
    return () => {
      stopWaiting()
      stopFlags?.()
    }
  }, [uid, endsAt, kind, planId, visible])
}

const offerShownKey = (uid: string, endsAt: string) => `antwork:trial-offer-shown:${uid}:${endsAt}`

/** `trial_offer_shown` (`placement: banner`), once per offer deadline per browser. */
function useTrialOfferShown(uid: string | undefined, offer: TrialOfferData | null, visible: boolean) {
  const endsAt = offer?.endsAt
  const percent = offer?.percentOff
  const yearlyPercent = offer?.yearlyKind === 'trial_end' ? offer.yearlyPercentOff : null
  useEffect(() => {
    if (!uid || !endsAt || !visible) return
    const key = offerShownKey(uid, endsAt)
    try {
      if (window.localStorage.getItem(key) === '1') return
      window.localStorage.setItem(key, '1')
    } catch {
      // error-reporting: log-only — storage blocked; the event may repeat on the next page.
    }
    return whenPostHogReady((posthog) => {
      posthog.capture(EVENTS.TRIAL_OFFER_SHOWN, {
        placement: 'banner',
        // The options the banner showed: the first month off, and the first year off when it is on.
        offers: yearlyPercent !== null ? ['trial_end_monthly', 'trial_end_yearly'] : ['trial_end_monthly'],
        percent_off: percent,
        ...(yearlyPercent !== null ? { yearly_percent_off: yearlyPercent } : {}),
        hours_to_deadline: Math.max(0, Math.round((Date.parse(endsAt) - Date.now()) / 3_600_000)),
      })
    })
  }, [uid, endsAt, percent, yearlyPercent, visible])
}

/**
 * The offer's line and its two links, straight to Checkout: the monthly plan
 * with the first month off, and the yearly plan with its own offer (or its
 * list price), so the monthly discount never pulls anyone away from yearly.
 * `phase` is before the trial's end (`ending`) or after it (`ended`).
 */
function useTrialOfferCopy(offer: TrialOfferData | null, phase: 'ending' | 'ended') {
  const t = useTranslations('plans.trialOffer')
  const locale = useLocale()
  const { subscription } = useSubscriptionContext()
  const currency = useDisplayCurrency(subscription?.plans?.currency ?? null)
  if (!offer) return null
  const plan = parsePaidPlan(offer.planId) ?? 'builder'
  const vars = {
    plan: PAID_PLAN_NAMES[plan],
    percent: offer.percentOff,
    price: money(usd(monthlyOfferPrice(offer.percentOff, currency, plan)), locale, currency),
    full: money(usd(planPrice(plan, 'month', currency)), locale, currency),
    deadline: formatTrialEnd(offer.endsAt, locale),
  }
  const start = (interval: 'month' | 'year') => `/pricing?start=${publicPlanId(plan)}&interval=${interval}`
  return {
    line: t(phase === 'ending' ? 'ending' : 'ended', vars),
    monthly: { href: start('month'), label: t('monthlyCta', { percent: offer.percentOff }) },
    yearly: {
      href: start('year'),
      label:
        offer.yearlyPercentOff !== null
          ? t('yearlyOffer', { percent: offer.yearlyPercentOff })
          : t('yearlyList', {
              price: money(usd(planPrice(plan, 'year', currency)), locale, currency),
              save: PLANS.yearlyDiscountPercent,
            }),
    },
  }
}

function TrialOfferLinks({ copy }: { copy: NonNullable<ReturnType<typeof useTrialOfferCopy>> }) {
  return (
    <span className="flex shrink-0 flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-3">
      <Link
        href={copy.monthly.href as never}
        className="font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
      >
        {copy.monthly.label}
      </Link>
      <Link href={copy.yearly.href as never} className="font-sans text-[12px] text-ink-soft hover:text-ink hover:underline">
        {copy.yearly.label}
      </Link>
    </span>
  )
}

/**
 * The trial's last days, on every workspace page: when it ends, to the
 * minute on this browser's clock, and what the drop to Free will do to this
 * user's own queue ("150 scheduled posts go back to drafts"). Numbers from
 * `/api/billing/trial-status`, the plan the hourly sweep carries out and the
 * "trial ends soon" email prints, so all three agree.
 *
 * The request also sends this browser's timezone, which the server keeps so
 * the emails print the end on the same clock. Dismissed for the session,
 * until a connect adds an account the end will pause (`noteAccountConnected`).
 * Hidden on compose, where the user is mid-task, and on Plan & billing,
 * whose plan box says the same (antwork.pen w3qBo). Keep links straight to
 * that section.
 */
export function TrialEndingBanner() {
  const t = useTranslations('plans.trialBanner')
  const { user } = useAuth()
  const pathname = useSafePathname()
  const params = useSearchParams()
  const { currentWorkspace } = useWorkspace()
  const { trial: data, ended } = useTrialStatus({ announce: true })
  const consequenceOf = useTrialConsequence()
  const titleOf = useTrialTitle()
  // Read in the first render too, now that the status can be known then: a
  // dismissed banner drawn for one frame and taken away moved the page up.
  const [dismissed, setDismissed] = useState(() => (user && data ? (readDismissed(user.uid, data.endsAt) ?? false) : false))

  useEffect(() => {
    const undismiss = () => setDismissed(false)
    window.addEventListener(UNDISMISS_EVENT, undismiss)
    return () => window.removeEventListener(UNDISMISS_EVENT, undismiss)
  }, [])

  useEffect(() => {
    if (!user || !data) return
    const stored = readDismissed(user.uid, data.endsAt)
    if (stored !== null) setDismissed(stored)
  }, [user, data])

  const priceCopy = useTrialPriceCopy()
  const { subscription } = useSubscriptionContext()
  const currency = useDisplayCurrency(subscription?.plans?.currency ?? null)
  const locale = useLocale()

  const hiddenHere =
    !!pathname?.includes('/compose') ||
    // Plan & billing folds the same facts into its plan box (antwork.pen w3qBo),
    // so the page never shows the warning twice.
    (!!pathname?.includes('/settings') && params.get('section') === 'billing')
  useTrialBannerViewed(user?.uid, data, !hiddenHere && !!data?.showBanner && !dismissed)
  const offer = data?.showBanner ? (data.monthlyOffer ?? null) : null
  const offerCopy = useTrialOfferCopy(offer, 'ending')
  useTrialOfferShown(user?.uid, offer, !hiddenHere && !dismissed)

  if (!user) return null
  if (hiddenHere) return null
  if (!data && ended) return <TrialEndedBanner ended={ended} uid={user.uid} workspaceId={currentWorkspace?.id} />
  // The review bonus card, under the countdown when both show.
  const review = data?.reviewOffer ? (
    <ReviewBonusCard offer={data.reviewOffer} onGranted={() => clearTrialStatusCache(user.uid)} />
  ) : null
  if (!data?.showBanner || dismissed) return review

  const consequence = consequenceOf(data)
  // `trial-price-copy`: a trial's button names what keeping it costs a month
  // ("Keep Pro · $19/mo"). A cancelled plan's price is whatever its
  // subscription bills, so it keeps the bare label.
  const trialPlan = parsePaidPlan(data.planId)
  const cta =
    priceCopy && data.kind !== 'plan' && trialPlan
      ? t('ctaPrice', { plan: data.planName, price: money(usd(planPrice(trialPlan, 'month', currency)), locale, currency) })
      : t('cta', { plan: data.planName })
  // A cancelled plan is kept on the plan page ("Keep <plan>"); a trial's link opens its plan.
  const href =
    data.kind === 'plan'
      ? billingHref({ workspaceId: currentWorkspace?.id })
      : billingHref({ plan: parsePaidPlan(data.planId), reason: 'trial', workspaceId: currentWorkspace?.id })

  const dismiss = () => {
    setDismissed(true)
    try {
      window.sessionStorage.setItem(dismissKey(user.uid, data.endsAt), '1')
    } catch {
      // error-reporting: log-only — storage blocked; dismissed until the next page.
    }
  }

  return (
    <>
      <div role="status" className="flex items-center gap-3 border-b border-[#F3D9A6] bg-[#FDF3DF] px-4 py-2.5 sm:px-6">
        <Clock className="h-4 w-4 shrink-0 text-[#B45309]" aria-hidden />
        <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
          {offerCopy && <span className="font-semibold text-[#C2410C]">{offerCopy.line}</span>}{' '}
          <span className="font-semibold">{titleOf(data)}</span>{' '}
          <span className="text-ink-soft">{consequence}</span>
        </p>
        {offerCopy ? (
          <TrialOfferLinks copy={offerCopy} />
        ) : (
          <Link
            href={href as never}
            className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
          >
            {cta}
          </Link>
        )}
        <button
          type="button"
          onClick={dismiss}
          aria-label={t('dismiss')}
          className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      {review}
    </>
  )
}

/**
 * Where the ended banner's link goes. Nothing connected: Connections, to
 * connect one. Something paused: Connections with the active-accounts picker
 * open (`?choose=active`), since on Connections a bare link is the page
 * itself and "Choose accounts" did nothing (#3595). Otherwise the plans.
 */
export function trialEndedLink(
  ended: Pick<TrialEndedData, 'kind' | 'accountsActive' | 'accountsPaused'>,
  workspaceId?: string
): { href: string; label: 'connect' | 'choose' | 'plans' } {
  if (workspaceId && ended.accountsActive === 0) {
    return { href: `/workspace/${workspaceId}/connections`, label: 'connect' }
  }
  if (workspaceId && ended.accountsPaused > 0) {
    return { href: `/workspace/${workspaceId}/connections?choose=active`, label: 'choose' }
  }
  return { href: billingHref({ reason: ended.kind === 'plan' ? null : 'trial', workspaceId }), label: 'plans' }
}

const endedDismissKey = (uid: string, endedAt: string) => `antwork:trial-ended-dismissed:${uid}:${endedAt}`

/**
 * The first two weeks after the trial (#3234): you're on Free, which accounts
 * still publish, how many are paused, and this month's posts, the same facts
 * as the "you're on Free now" email. When something is paused, or nothing
 * is connected, the link opens Connections (where Choose active accounts
 * swaps which ones publish); otherwise the plans. Dismissed for good on this
 * browser, since it explains rather than warns.
 */
function TrialEndedBanner({
  ended,
  uid,
  workspaceId,
}: {
  ended: TrialEndedData
  uid: string
  workspaceId?: string
}) {
  const t = useTranslations('plans.trialEndedBanner')
  const locale = useLocale()
  const offer = ended.monthlyOffer ?? null
  const offerCopy = useTrialOfferCopy(offer, 'ended')
  // The offer is news even to someone who dismissed the explainer, so it has its own key.
  const key = endedDismissKey(uid, ended.endedAt) + (offer ? ':monthly-offer' : '')
  // Read on first render: this mounts only after the client fetched `ended`,
  // so there is no server render to disagree with.
  const [dismissed, setDismissed] = useState(() => {
    try {
      return window.localStorage.getItem(key) === '1'
    } catch {
      // error-reporting: log-only — storage blocked; the banner shows.
      return false
    }
  })

  useTrialOfferShown(uid, offer, !dismissed)

  if (dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(key, '1')
    } catch {
      // error-reporting: log-only — storage blocked; dismissed until the next page.
    }
  }

  const limit = ended.postsLimit
  const atCap = limit !== null && ended.postsUsed >= limit
  const resetOn = ended.postsResetAt
    ? new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-US', { month: 'long', day: 'numeric' }).format(
        new Date(ended.postsResetAt)
      )
    : null
  const parts =
    ended.accountsActive === 0
      ? [t('none', { free: ended.freeAccounts, limit: limit ?? 0 })]
      : [
          t('active', { count: ended.accountsActive }),
          ...(ended.accountsPaused > 0 ? [t('paused', { count: ended.accountsPaused, free: ended.freeAccounts })] : []),
          ...(limit === null
            ? []
            : atCap && resetOn
              ? [t('postsFull', { limit, date: resetOn })]
              : [t('postsLeft', { left: Math.max(0, limit - ended.postsUsed), limit })]),
        ]
  const target = trialEndedLink(ended, workspaceId)
  // The first month off, with its deadline, leads; its links open Checkout.
  return (
    <div role="status" className="flex items-center gap-3 border-b border-rule bg-band px-4 py-2.5 sm:px-6">
      <Info className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t(ended.kind === 'plan' ? 'titlePlan' : 'title', { plan: ended.planName })}</span>{' '}
        {offerCopy && <span className="font-semibold text-[#C2410C]">{offerCopy.line}</span>}{' '}
        <span className="text-ink-soft">{parts.join(' ')}</span>
      </p>
      {offerCopy ? (
        <TrialOfferLinks copy={offerCopy} />
      ) : (
        <Link href={target.href as never} className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline">
          {t(target.label)}
        </Link>
      )}
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('dismiss')}
        className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
