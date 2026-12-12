'use client'

import { useEffect, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ExternalLink, Gift, Loader2, X } from 'lucide-react'
import { toast } from 'sonner'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { EVENTS } from '@/lib/events'
import { REVIEW_LINK_MAX, TESTIMONIAL_SITE, type ReviewSite } from '@/lib/billing/review-bonus'
import { apiResponseError } from '@/lib/client-failure'

/** What `/api/billing/trial-status` offers inside a trial: the days and the external sites. */
export interface ReviewOfferData {
  days: number
  sites: ReviewSite[]
}

const dismissKey = (uid: string) => `antwork:review-offer-dismissed:${uid}`
const shownKey = (uid: string) => `antwork:review-offer-shown:${uid}`

/** The testimonial page, marked so it tells the reader about the bonus. */
export const REVIEW_TESTIMONIAL_HREF = '/testimonial?from=review-bonus'

function capture(event: string, properties: Record<string, unknown> = {}) {
  whenPostHogReady((posthog) => posthog.capture(event, properties))
}

/**
 * The review bonus card (`billing/review-bonus.ts`), under the trial banner
 * on every workspace page while the trial user is eligible: an honest review,
 * good or bad, earns more trial days once. The in-app testimonial is always
 * offered; each external site in `REVIEW_BONUS_SITES` gets a button that
 * opens its review page and then asks "I left my review", with an optional
 * link. Dismissed for good on this browser.
 */
export function ReviewBonusCard({
  offer,
  onGranted,
}: {
  offer: ReviewOfferData
  /** The trial's new end, ISO: the caller drops its cached status. */
  onGranted: (trialEndsAt: string) => void
}) {
  const t = useTranslations('plans.reviewOffer')
  const locale = useLocale()
  const { user } = useAuth()
  const [dismissed, setDismissed] = useState(() => {
    try {
      return !!user && window.localStorage.getItem(dismissKey(user.uid)) === '1'
    } catch {
      // error-reporting: log-only — storage blocked; the card shows.
      return false
    }
  })
  const [site, setSite] = useState<ReviewSite | null>(null)
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)

  const uid = user?.uid
  const visible = !!uid && !dismissed
  useEffect(() => {
    if (!uid || !visible) return
    try {
      if (window.sessionStorage.getItem(shownKey(uid)) === '1') return
      window.sessionStorage.setItem(shownKey(uid), '1')
    } catch {
      // error-reporting: log-only — storage blocked; the event may repeat on the next page.
    }
    capture(EVENTS.REVIEW_OFFER_SHOWN, { placement: 'card', days: offer.days, sites: offer.sites.length })
  }, [uid, visible, offer.days, offer.sites.length])

  if (!user || dismissed) return null

  const dismiss = () => {
    setDismissed(true)
    try {
      window.localStorage.setItem(dismissKey(user.uid), '1')
    } catch {
      // error-reporting: log-only — storage blocked; dismissed until the next page.
    }
  }

  const claim = async () => {
    if (!site) return
    setSending(true)
    try {
      const res = await fetch('/api/billing/review-bonus', {
        method: 'POST',
        headers: { Authorization: `Bearer ${await user.getIdToken()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ site: site.id, link: link.trim() || null }),
      })
      if (!res.ok) {
        const error = await apiResponseError(res, 'Could not add the days')
        toast.error(error.code === 'invalid_link' ? t('invalidLink') : t('error'))
        return
      }
      const { trialEndsAt } = (await res.json()) as { trialEndsAt: string }
      toast.success(t('granted', { date: formatEnd(trialEndsAt, locale) }))
      setDismissed(true)
      onGranted(trialEndsAt)
    } catch {
      // error-reporting: log-only — the visitor's network; they can press again.
      toast.error(t('error'))
    } finally {
      setSending(false)
    }
  }

  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule bg-band px-4 py-2.5 sm:px-6">
      <Gift className="h-4 w-4 shrink-0 text-[#C2410C]" aria-hidden />
      <p className="min-w-0 flex-1 font-sans text-[13px] text-ink">
        <span className="font-semibold">{t('title', { days: offer.days })}</span>{' '}
        <span className="text-ink-soft">{site ? t('leftReviewHint', { site: site.name }) : t('body')}</span>
      </p>
      {site ? (
        <form
          className="flex shrink-0 items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void claim()
          }}
        >
          <input
            type="url"
            inputMode="url"
            value={link}
            maxLength={REVIEW_LINK_MAX}
            onChange={(e) => setLink(e.target.value)}
            placeholder={t('linkPlaceholder')}
            aria-label={t('linkLabel')}
            className="w-[220px] rounded-[4px] border border-rule bg-white px-2 py-1 font-sans text-[12.5px] text-ink placeholder:text-ink-soft focus:outline-none focus:ring-2 focus:ring-flame/20"
          />
          <button
            type="submit"
            disabled={sending}
            className="inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline disabled:opacity-60"
          >
            {sending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
            {t('leftReview')}
          </button>
        </form>
      ) : (
        <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1">
          {offer.sites.map((entry) => (
            <a
              key={entry.id}
              href={entry.url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                capture(EVENTS.REVIEW_OFFER_CLICKED, { placement: 'card', site: entry.id })
                setSite(entry)
              }}
              className="inline-flex items-center gap-1 font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
            >
              {t('reviewOn', { site: entry.name })}
              <ExternalLink className="h-3 w-3" aria-hidden />
            </a>
          ))}
          <Link
            href={REVIEW_TESTIMONIAL_HREF as never}
            onClick={() => capture(EVENTS.REVIEW_OFFER_CLICKED, { placement: 'card', site: TESTIMONIAL_SITE })}
            className="font-sans text-[13px] font-semibold text-[#C2410C] hover:underline"
          >
            {t('testimonial')}
          </Link>
        </div>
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

/** The new end's day, on this browser's clock. */
export function formatEnd(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale === 'es' ? 'es-ES' : 'en-US', { month: 'long', day: 'numeric' }).format(
    new Date(iso)
  )
}
