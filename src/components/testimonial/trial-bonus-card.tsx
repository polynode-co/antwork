'use client'

import { useLocale, useTranslations } from 'next-intl'
import { ArrowRight, Gift } from 'lucide-react'
import { REVIEW_BONUS_DAYS, extendedTrialEnd } from '@/lib/billing/review-bonus'

/** One end of the trial as the card prints it: "Dec 12" over "Friday, 10:57". */
export interface TrialEndParts {
  /** Month and day: "Dec 12", "12 dic". */
  date: string
  /** Weekday and time: "Friday, 10:57", "viernes, 10:57". */
  dayTime: string
  /** Weekday and date, for the sentence: "Friday, Dec 12". */
  dayDate: string
}

/**
 * `iso` in the person's locale and on their clock (`timeZone`, by default
 * this browser's: the zone `/api/billing/trial-status` also stores, so the
 * emails print the same end).
 */
export function trialEndParts(iso: string, locale: string, timeZone?: string): TrialEndParts {
  const tag = locale === 'es' ? 'es-ES' : 'en-US'
  const at = new Date(iso)
  const format = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(tag, { ...options, ...(timeZone ? { timeZone } : {}) }).format(at)
  const date = format({ month: 'short', day: 'numeric' }).replace(/\.$/, '')
  const weekday = format({ weekday: 'long' })
  const time = format({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  return { date, dayTime: `${weekday}, ${time}`, dayDate: `${weekday}, ${date}` }
}

/** The trial's end now and after the review bonus, both as the card prints them. */
export function reviewBonusDates(endsAt: string, locale: string, timeZone?: string) {
  return {
    now: trialEndParts(endsAt, locale, timeZone),
    after: trialEndParts(new Date(extendedTrialEnd(Date.parse(endsAt))).toISOString(), locale, timeZone),
  }
}

const tileLabel = 'font-mono text-[9.5px] font-semibold tracking-[0.12em] uppercase'

/**
 * The review bonus on the testimonial page (antwork.pen, "App - Testimonial ·
 * review bonus with the user's dates"): the trial's end now, struck through,
 * and the end once this testimonial is sent, so the extra days are a date
 * before anyone starts writing. Shown only while the bonus can still be
 * granted; the caller decides that. The "after" tile's label is ink, not
 * the design's white: white on flame fails contrast (`orange-label-contrast`).
 */
export function TrialBonusCard({ endsAt, plan }: { endsAt: string; plan: string }) {
  const t = useTranslations('testimonialForm.bonus')
  const locale = useLocale()
  const { now, after } = reviewBonusDates(endsAt, locale)

  return (
    <section
      aria-label={t('eyebrow', { days: REVIEW_BONUS_DAYS })}
      data-testid="trial-bonus-card"
      className="flex flex-col gap-3.5 rounded-[6px] border-[1.5px] border-[#F6D5C4] bg-[#FFF1EA] px-5 py-[18px]"
    >
      <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.11em] uppercase text-[#C2410C]">
        <Gift className="h-[13px] w-[13px] text-[#FF6D1F]" strokeWidth={2.5} aria-hidden />
        {t('eyebrow', { days: REVIEW_BONUS_DAYS })}
      </span>

      <div className="flex flex-col items-start gap-2 min-[420px]:flex-row min-[420px]:items-center min-[420px]:gap-3.5">
        <div className="flex flex-col gap-[3px] rounded-[4px] border-[1.5px] border-[#E5E2DC] bg-white px-3.5 py-2.5">
          <span className={`${tileLabel} text-[#8C857D]`}>{t('nowLabel')}</span>
          <span className="font-ibm-plex text-[20px] leading-[26px] font-bold text-[#777777] line-through decoration-[1.5px]">
            {now.date}
          </span>
          <span className="font-sans text-[12px] text-[#777777]">{now.dayTime}</span>
        </div>
        <ArrowRight
          className="h-5 w-5 shrink-0 rotate-90 text-[#FF6D1F] min-[420px]:rotate-0"
          strokeWidth={2.25}
          aria-hidden
        />
        <div className="flex flex-col gap-[3px] rounded-[4px] border-[1.5px] border-[#1A1A1A] bg-[#FF6D1F] px-3.5 py-2.5 text-[#1A1A1A]">
          <span className={tileLabel}>{t('afterLabel')}</span>
          <span className="font-ibm-plex text-[20px] leading-[26px] font-bold">{after.date}</span>
          <span className="font-sans text-[12px]">{after.dayTime}</span>
        </div>
      </div>

      <p className="font-sans text-[13.5px] leading-[20px] text-[#555555]">
        {t('note', { end: now.date, newEnd: after.dayDate, plan })}
      </p>
    </section>
  )
}
