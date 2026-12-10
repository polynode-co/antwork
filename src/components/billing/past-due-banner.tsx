'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { useSearchParams } from 'next/navigation'
import { AlertTriangle, X } from 'lucide-react'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { useSubscriptionContext, type UserSubscription } from '@/contexts/subscription-context'
import { PAID_PLAN_NAMES } from '@/lib/billing/entitlements'
import { pastDueGraceEnd } from '@/lib/billing/past-due'
import { reportClientFailure } from '@/lib/client-failure'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { EVENTS } from '@/lib/events'
import { formatTrialEnd } from '@/components/billing/trial-ending-banner'

/** What the banner says, or `null` when the subscription is not past due. */
export interface PastDueBannerData {
  planName: string
  /** When the plan drops to Free (ISO), `null` before the failure is stamped. */
  graceEndsAt: string | null
  /** The unpaid invoice's Stripe page; without it, the portal's card form. */
  invoiceUrl: string | null
  billingModel: 'plans' | 'legacy'
}

/**
 * Whether the user is in a failed renewal, on any billing model: a plans
 * subscription (`plans.pastDueDetail`) or an old-model one
 * (`subscriptionStatus: 'past_due'`). Per-account billing stores no status
 * of its own, so it has nothing to show.
 */
export function pastDueBannerOf(subscription: UserSubscription | null | undefined): PastDueBannerData | null {
  if (!subscription || subscription.billingOff) return null
  const detail = subscription.plans?.pastDueDetail
  if (subscription.billingModel === 'plans') {
    if (!detail) return null
    return {
      planName: PAID_PLAN_NAMES[detail.plan],
      graceEndsAt: detail.graceEndsAt,
      invoiceUrl: detail.invoiceUrl,
      billingModel: 'plans',
    }
  }
  if (subscription.subscriptionStatus !== 'past_due' || subscription.plan === 'free') return null
  const end = pastDueGraceEnd(subscription.subscriptionPastDueSince)
  return {
    planName: 'Pro',
    graceEndsAt: end === null ? null : new Date(end).toISOString(),
    invoiceUrl: null,
    billingModel: 'legacy',
  }
}

/** Today on this browser's clock, the unit the banner is hidden for. */
function today(): string {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

const dismissKey = (uid: string, day: string) => `antwork:past-due-dismissed:${uid}:${day}`
const shownKey = (uid: string, day: string) => `antwork:past-due-shown:${uid}:${day}`

function readFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === '1'
  } catch {
    // error-reporting: log-only — storage blocked; the banner shows.
    return false
  }
}

function writeFlag(key: string): void {
  try {
    window.localStorage.setItem(key, '1')
  } catch {
    // error-reporting: log-only — storage blocked; hidden until the next page.
  }
}

/**
 * A renewal that failed, on every workspace page (`billing/past-due.ts`):
 * the plan at stake, when it drops to Free on this browser's clock, and one
 * button to fix it. The button opens the unpaid invoice's Stripe page, where
 * a new card pays it at once, or the portal's card form when there is no
 * invoice link. Hidden for the rest of the day when dismissed, never for good:
 * it comes back tomorrow while the payment is still missing. Not on Plan &
 * billing, whose plan box says the same.
 */
export function PastDueBanner() {
  const t = useTranslations('plans.pastDueBanner')
  const locale = useLocale()
  const { user } = useAuth()
  const { subscription } = useSubscriptionContext()
  const pathname = useSafePathname()
  const params = useSearchParams()
  const data = pastDueBannerOf(subscription)
  const [day] = useState(today)
  // The page's clock, read once: the grace is days long, so a minute's drift does not matter.
  const [nowMs] = useState(() => Date.now())
  const [justDismissed, setJustDismissed] = useState(false)
  const [busy, setBusy] = useState(false)
  const dismissed = justDismissed || (!!user && readFlag(dismissKey(user.uid, day)))

  const hiddenHere = !!pathname?.includes('/settings') && params.get('section') === 'billing'
  const visible = !!user && !!data && !dismissed && !hiddenHere
  const graceEndsAt = data?.graceEndsAt ?? null
  const model = data?.billingModel

  // `past_due_banner_shown`, once a day per browser.
  useEffect(() => {
    if (!visible || !user) return
    const key = shownKey(user.uid, day)
    if (readFlag(key)) return
    writeFlag(key)
    return whenPostHogReady((posthog) => {
      posthog.capture(EVENTS.PAST_DUE_BANNER_SHOWN, {
        billing_model: model,
        grace_over: graceEndsAt !== null && Date.parse(graceEndsAt) <= nowMs,
        days_left:
          graceEndsAt === null ? null : Math.max(0, Math.ceil((Date.parse(graceEndsAt) - nowMs) / 86_400_000)),
      })
    })
  }, [visible, user, day, model, graceEndsAt, nowMs])

  if (!visible || !data || !user) return null

  const graceOver = data.graceEndsAt !== null && Date.parse(data.graceEndsAt) <= nowMs
  const detail =
    data.graceEndsAt === null
      ? t('graceUnknown', { plan: data.planName })
      : graceOver
        ? t('graceOver', { plan: data.planName })
        : t('graceUntil', { plan: data.planName, when: formatTrialEnd(data.graceEndsAt, locale) })

  const update = async () => {
    const target = data.invoiceUrl ? 'invoice' : 'portal'
    whenPostHogReady((posthog) => {
      posthog.capture(EVENTS.PAST_DUE_UPDATE_CLICKED, { target, billing_model: data.billingModel, grace_over: graceOver })
    })
    if (data.invoiceUrl) {
      window.location.assign(data.invoiceUrl)
      return
    }
    setBusy(true)
    try {
      const { StripeService } = await import('@/services/stripe-service')
      const { url } = await StripeService.createCustomerPortalSession(
        {
          customerId: subscription?.stripeCustomerId ?? '',
          returnUrl: window.location.href,
          flow: 'payment_method_update',
        },
        await user.getIdToken()
      )
      window.location.assign(url)
    } catch (error) {
      reportClientFailure(error, 'billing.past_due_banner_portal')
      toast.error(t('failed'))
      setBusy(false)
    }
  }

  const dismiss = () => {
    setJustDismissed(true)
    writeFlag(dismissKey(user.uid, day))
  }

  return (
    <div role="alert" className="flex items-center gap-3 border-b border-[#F5C2B8] bg-[#FDECE8] px-4 py-2.5 sm:px-6">
      <AlertTriangle className="h-4 w-4 shrink-0 text-flame" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t('title', { plan: data.planName })}</span>{' '}
        <span className="text-ink-soft">{detail}</span>
      </p>
      <button
        type="button"
        onClick={update}
        disabled={busy}
        className="shrink-0 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline disabled:opacity-60"
      >
        {busy ? t('working') : t('cta')}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={t('dismiss')}
        title={t('dismiss')}
        className="shrink-0 rounded-[4px] p-1 text-ink-soft hover:bg-white/60 hover:text-ink"
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </button>
    </div>
  )
}
