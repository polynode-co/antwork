'use client'

import React, { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useTranslations, useLocale } from 'next-intl'
import { toast } from 'sonner'
import { ArrowRight, Check, Loader2, Lock, Quote, Star } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { RaisedButton, raisedClass } from '@/components/ui/raised-button'
import { TestimonialCard } from '@/components/testimonial/testimonial-card'
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits'
import { REVIEW_BONUS_DAYS, TESTIMONIAL_SITE } from '@/lib/billing/review-bonus'
import { OFFER_PLACEMENT_PARAM, linkPlacement } from '@/lib/billing/offer-placement'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { EVENTS } from '@/lib/events'
import { formatEnd } from '@/components/billing/review-bonus-card'
import { clearTrialStatusCache, useTrialEnding } from '@/components/billing/trial-ending-banner'
import { TrialBonusCard } from '@/components/testimonial/trial-bonus-card'

/**
 * Per-field rejection copy, keyed by the `field` the route names.
 *
 * The limits come from the shared module, so the number someone is told is by
 * construction the number the route enforces.
 */
const FIELD_ERRORS = {
  name: { key: 'errors.name', values: { max: TESTIMONIAL_LIMITS.name.max } },
  role: { key: 'errors.role', values: { max: TESTIMONIAL_LIMITS.role.max } },
  company: { key: 'errors.company', values: { max: TESTIMONIAL_LIMITS.company.max } },
  linkUrl: { key: 'errors.linkUrl', values: { max: TESTIMONIAL_LIMITS.linkUrl.max } },
  text: { key: 'errors.text', values: { min: TESTIMONIAL_LIMITS.text.min } },
  rating: { key: 'errors.rating', values: {} },
} as const

type FieldKey = keyof typeof FIELD_ERRORS

const labelClass =
  'font-mono text-[10px] font-semibold tracking-[0.12em] uppercase text-[#8C857D]'
const hintClass = 'font-sans text-[11.5px] leading-[17px] text-[#777777]'
const inputClass =
  'w-full bg-white border-[1.5px] border-[#D8D3C9] rounded-[4px] px-[13px] py-[11px] ' +
  'font-sans text-[14px] text-[#1A1A1A] placeholder:text-[#A8A29B] ' +
  'focus:outline-none focus:border-[#1A1A1A] focus:ring-2 focus:ring-flame/20'

export function TestimonialForm() {
  const t = useTranslations('testimonialForm')
  const locale = useLocale()
  const { user, userProfile } = useAuth()
  const { currentWorkspace } = useWorkspace()

  // Prefilled, not fixed. The workspace name is a guess at the company, and
  // often not what someone wants under their own words on a public page.
  const [name, setName] = useState('')
  const [company, setCompany] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [rating, setRating] = useState(5)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  // Came from the review bonus card or email: the page shows the bonus with
  // this person's own dates, and says the days do not depend on what is written.
  const searchParams = useSearchParams()
  const fromReviewBonus = searchParams.get('from') === 'review-bonus'
  // An email's or an AI's link says where the offer was shown; arriving is its click.
  const arrivedFrom = fromReviewBonus ? linkPlacement(searchParams.get(OFFER_PLACEMENT_PARAM)) : null
  const uid = user?.uid
  useEffect(() => {
    if (!arrivedFrom || !uid) return
    try {
      const key = `antwork:review-offer-clicked:${uid}:${arrivedFrom}`
      if (window.sessionStorage.getItem(key) === '1') return
      window.sessionStorage.setItem(key, '1')
    } catch {
      // error-reporting: log-only — storage blocked; a reload may count the click again.
    }
    whenPostHogReady((posthog) =>
      posthog.capture(EVENTS.REVIEW_OFFER_CLICKED, { site: TESTIMONIAL_SITE, placement: arrivedFrom })
    )
  }, [arrivedFrom, uid])
  // The same trial end the banner shows (`/api/billing/trial-status`). Its
  // `reviewOffer` is set only while the bonus can still be granted: in a
  // trial, past its first days, a post published, not granted before.
  const trial = useTrialEnding({ announce: false })
  const bonusOffer =
    fromReviewBonus && trial?.kind !== 'plan' && trial?.reviewOffer ? { endsAt: trial.endsAt, plan: trial.planName } : null
  // The trial's new end, when this testimonial granted the review bonus.
  const [bonusEndsAt, setBonusEndsAt] = useState<string | null>(null)

  const profileName = userProfile?.displayName || user?.displayName || ''
  const email = user?.email || userProfile?.email || ''
  const effectiveName = (profileName || name).trim()
  const effectiveCompany = company ?? currentWorkspace?.name ?? ''

  /**
   * Where "go to app" lands. This page carries no sidebar and no header - it is
   * reached from a link in an email, not from navigation - so without this it
   * is a dead end in both states.
   *
   * `/home` rather than a hardcoded dashboard when no workspace is resolved
   * yet: it is the app's own redirect-only route and already knows how to pick
   * one.
   */
  const appHref = currentWorkspace ? `/workspace/${currentWorkspace.id}/dashboard` : '/home'

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user) return
    setIsSubmitting(true)
    try {
      const token = await user.getIdToken()
      const res = await fetch('/api/testimonials', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: effectiveName,
          company: effectiveCompany,
          text,
          rating,
          locale,
        }),
      })

      if (!res.ok) {
        if (res.status === 429) {
          toast.error(t('rateLimited'))
          return
        }
        const field = await res
          .json()
          .then((b: { field?: string }) => b?.field)
          // error-reporting: log-only — the 400 body is ours and is always
          // JSON, but a proxy or an interstitial can return something else.
          .catch(() => undefined)
        const known = field && field in FIELD_ERRORS ? FIELD_ERRORS[field as FieldKey] : null
        toast.error(known ? t(known.key, known.values) : t('error'))
        return
      }

      const result = (await res
        .json()
        // error-reporting: log-only — the testimonial is saved; only the bonus line is missing.
        .catch(() => null)) as { reviewBonus?: { trialEndsAt?: string } | null } | null
      const endsAt = result?.reviewBonus?.trialEndsAt ?? null
      if (endsAt) {
        setBonusEndsAt(endsAt)
        clearTrialStatusCache(user.uid)
      }
      setSubmitted(true)
    } catch {
      // error-reporting: log-only — a dropped connection or an offline tab,
      // which is the visitor's network and not a defect here.
      toast.error(t('error'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const preview = (
    <div className="flex flex-col gap-3.5 min-w-0">
      <span className={labelClass}>{submitted ? t('preview.sent') : t('preview.label')}</span>
      <div className="bg-[#FAF7F1] border border-[#E5E2DC] rounded-[6px] px-5 py-8 sm:px-10 sm:py-11">
        <TestimonialCard
          testimonial={{
            text: text.trim() || t('preview.empty'),
            rating,
            name: effectiveName || t('preview.anonymous'),
            tagline: effectiveCompany.trim() || null,
            avatar: null,
          }}
          className={text.trim() ? '' : '[&_blockquote]:text-[#A8A29B]'}
        />
      </div>
    </div>
  )

  return (
    <div className="min-h-screen flex flex-col bg-[#FDFCF9]">
      <header className="flex items-center justify-between px-4 sm:px-8 py-5">
        <span className="font-ibm-plex text-[16px] font-bold text-[#1A1A1A]">antwork</span>
        {!submitted && (
          <Link
            href={appHref}
            className="inline-flex items-center gap-1.5 font-sans text-[13px] text-[#777777] hover:text-[#1A1A1A] transition-colors"
          >
            {t('goToApp')}
            <ArrowRight className="w-[13px] h-[13px]" />
          </Link>
        )}
      </header>

      <main className="flex-1 flex items-center px-4 sm:px-8 xl:px-[160px] py-8 lg:py-12">
        <div className="w-full grid grid-cols-1 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] gap-12 xl:gap-[88px] items-center">
          {submitted ? (
            <div className="flex flex-col gap-7">
              <div className="flex flex-col gap-3">
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold tracking-[0.1em] uppercase text-[#FF6D1F]">
                  <Check className="w-[13px] h-[13px]" strokeWidth={2.5} />
                  {t('sentEyebrow')}
                </span>
                <h1 className="font-ibm-plex text-[30px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-bold text-[#1A1A1A]">
                  {t('thanksTitle')}
                </h1>
                <p className="font-sans text-[15px] leading-[23px] text-[#555555]">
                  {t('thanksBody')}
                </p>
                {bonusEndsAt && (
                  <p className="font-sans text-[15px] leading-[23px] font-semibold text-[#1A1A1A]">
                    {t('reviewBonusGranted', { days: REVIEW_BONUS_DAYS, date: formatEnd(bonusEndsAt, locale) })}
                  </p>
                )}
              </div>
              <Link
                href={appHref}
                className={`self-start ${raisedClass('primary', 'gap-2 px-5 py-[11px] rounded-[4px] font-sans text-[15px] font-semibold')}`}
              >
                {t('goToApp')}
                <ArrowRight className="w-4 h-4 shrink-0" />
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-[30px]">
              <div className="flex flex-col gap-3">
                <span className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold tracking-[0.1em] uppercase text-[#FF6D1F]">
                  <Quote className="w-[13px] h-[13px]" strokeWidth={2.5} />
                  {t('eyebrow')}
                </span>
                <h1 className="font-ibm-plex text-[30px] leading-[36px] sm:text-[38px] sm:leading-[44px] font-bold text-[#1A1A1A]">
                  {t('title')}
                </h1>
                <p className="font-sans text-[15px] leading-[23px] text-[#555555]">{t('intro')}</p>
              </div>

              {bonusOffer && <TrialBonusCard endsAt={bonusOffer.endsAt} plan={bonusOffer.plan} />}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-[14px]">
                <div className="flex flex-col gap-[7px]">
                  <label className={labelClass} htmlFor="email">
                    {t('fields.email')}
                  </label>
                  <div className="flex items-center gap-[9px] bg-[#FAF7F1] border-[1.5px] border-[#E5E2DC] rounded-[4px] px-[13px] py-[11px]">
                    <input
                      id="email"
                      type="email"
                      readOnly
                      value={email}
                      className="flex-1 min-w-0 bg-transparent font-sans text-[14px] text-[#777777] focus:outline-none"
                    />
                    <Lock className="w-3.5 h-3.5 shrink-0 text-[#8C857D]" />
                  </div>
                  <p className={hintClass}>{t('hints.email')}</p>
                </div>

                <div className="flex flex-col gap-[7px]">
                  <label className="flex items-center gap-1.5" htmlFor="company">
                    <span className={labelClass}>{t('fields.company')}</span>
                    <span className="font-mono text-[10px] tracking-[0.12em] uppercase text-[#D8D3C9]">
                      {t('optional')}
                    </span>
                  </label>
                  <input
                    id="company"
                    name="company"
                    type="text"
                    maxLength={TESTIMONIAL_LIMITS.company.max}
                    value={effectiveCompany}
                    onChange={(e) => setCompany(e.target.value)}
                    className={inputClass}
                  />
                  <p className={hintClass}>{t('hints.company')}</p>
                </div>

                {/* Only when the account has no name to credit: the route
                    needs one, and the design otherwise takes it from the
                    profile. */}
                {!profileName && (
                  <div className="flex flex-col gap-[7px] sm:col-span-2">
                    <label className={labelClass} htmlFor="name">
                      {t('fields.name')}
                    </label>
                    <input
                      id="name"
                      name="name"
                      type="text"
                      required
                      maxLength={TESTIMONIAL_LIMITS.name.max}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-[7px]">
                <span className={labelClass} id="rating-label">
                  {t('fields.rating')}
                </span>
                <div className="flex items-center gap-1.5">
                  <div className="flex gap-1.5" role="radiogroup" aria-labelledby="rating-label">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={rating === value}
                        aria-label={t('ratingOf', { value })}
                        onClick={() => setRating(value)}
                        className="rounded-[2px] focus:outline-none focus-visible:ring-2 focus-visible:ring-flame/40"
                      >
                        <Star
                          className={
                            value <= rating
                              ? 'w-[22px] h-[22px] text-[#FF6D1F] fill-[#FF6D1F]'
                              : 'w-[22px] h-[22px] text-[#D8D3C9]'
                          }
                          strokeWidth={1.5}
                        />
                      </button>
                    ))}
                  </div>
                  <span className="font-mono text-[11px] text-[#777777] tabular-nums">
                    {t('ratingValue', { value: rating })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col gap-[7px]">
                <label className={labelClass} htmlFor="text">
                  {t('fields.text')}
                </label>
                <textarea
                  id="text"
                  name="text"
                  required
                  minLength={TESTIMONIAL_LIMITS.text.min}
                  maxLength={TESTIMONIAL_LIMITS.text.max}
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder={t('placeholders.text')}
                  className="w-full h-[168px] resize-y bg-white border-[1.5px] border-[#1A1A1A] rounded-[4px] shadow-[0_2px_0_#525252] px-3.5 py-3 font-sans text-[14px] leading-[22px] text-[#1A1A1A] placeholder:text-[#A8A29B] focus:outline-none focus:ring-2 focus:ring-flame/20"
                />
                <div className="flex items-baseline justify-between gap-3">
                  <p className={hintClass}>{t('hints.text', { min: TESTIMONIAL_LIMITS.text.min })}</p>
                  <span className="font-mono text-[11px] text-[#777777] tabular-nums shrink-0">
                    {text.length}/{TESTIMONIAL_LIMITS.text.max}
                  </span>
                </div>
              </div>

              <RaisedButton
                type="submit"
                variant="primary"
                disabled={isSubmitting || !user}
                className="self-start gap-2 px-5 py-[11px] rounded-[4px] font-sans text-[15px] font-semibold"
              >
                {bonusOffer ? t('submitBonus', { days: REVIEW_BONUS_DAYS }) : t('submit')}
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ArrowRight className="w-4 h-4" />
                )}
              </RaisedButton>
            </form>
          )}

          {preview}
        </div>
      </main>
    </div>
  )
}
