'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { visitorRegion } from '@/lib/visitor-region'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { useAuth } from '@/components/auth/auth-context'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { surfaceFor } from '@/lib/surface'
import { posthogAnalytics } from '@/lib/analytics'
import {
  applyRegionConsent,
  COOKIE_SETTINGS_EVENT,
  needsConsentAnswer,
  recordConsentChoice,
  reopenCookieSettings,
  whenVisitorEngages,
  type ConsentSurface,
} from '@/lib/cookie-consent'

/**
 * The cookie question. PostHog runs cookieless until the visitor chooses
 * (`posthog-provider.tsx`: `cookieless_mode: 'on_reject'` with opt-out by
 * default), so visits are counted either way. "Accept" turns on PostHog's
 * cookie, which links visits across days and enables identify and session
 * replay. Each choice is captured as `cookie_consent_chosen` with `surface`, so
 * the accept rate is a PostHog insight per surface.
 *
 * Two forms of the same question, never both:
 * - `banner` on public pages, after the first scroll, click or key press, or
 *   5 seconds (`lib/cookie-consent.ts`). Nothing runs with a cookie before an
 *   answer, so waiting loses nothing.
 * - `app` inside the signed-in app: a small card that says why, shown once the
 *   user is known.
 *
 * Shown only to visitors in countries that require consent
 * (`/api/consent-region`); elsewhere the cookie goes on without asking. Never
 * shown when PostHog isn't configured, since then there is no cookie to ask
 * about. Once answered it is not shown again until "Cookie settings" (footer,
 * account menu) reopens it.
 */
export function CookieBanner() {
  const pathname = usePathname() ?? ''
  const { user } = useAuth()
  const inApp = surfaceFor(pathname) === 'app'
  // The visitor is in a consent country and has not answered.
  const [unanswered, setUnanswered] = useState(false)
  const [engaged, setEngaged] = useState(false)
  const [reopened, setReopened] = useState(false)

  useEffect(() => {
    let cancelled = false
    // PostHog loads after the page has painted (posthog-lazy.ts); the question
    // waits for it, as it always waited for init.
    const stop = whenPostHogReady((posthog) => {
      if (!needsConsentAnswer(posthog)) return
      // Only where the law asks for consent (lib/consent-region.ts). If the
      // check fails, ask.
      // Elsewhere the provider has already opted in at init, before the first
      // pageview; this only covers an SDK started by the crash path.
      void visitorRegion().then((region) => {
        if (cancelled) return
        if (region.consent) setUnanswered(true)
        else applyRegionConsent(posthog, region)
      })
    })
    const reopen = () => setReopened(true)
    window.addEventListener(COOKIE_SETTINGS_EVENT, reopen)
    return () => {
      cancelled = true
      stop()
      window.removeEventListener(COOKIE_SETTINGS_EVENT, reopen)
    }
  }, [])

  // Public pages wait for a first interaction or a few seconds.
  useEffect(() => {
    if (!unanswered || engaged || inApp) return
    return whenVisitorEngages(window, () => setEngaged(true))
  }, [unanswered, engaged, inApp])

  const surface: ConsentSurface = inApp ? 'app' : 'banner'
  const open = reopened || (unanswered && (inApp ? !!user : engaged))

  const choose = (accepted: boolean) => {
    // "Cookie settings" can reopen the prompt before the SDK is up; the answer
    // is applied once it is.
    const page = window.location.pathname
    whenPostHogReady((posthog) => {
      recordConsentChoice(posthog, accepted, surface, page)
      // A signed-in session was identified before this answer existed.
      posthogAnalytics.reapplyIdentity()
    })
    setUnanswered(false)
    setReopened(false)
  }

  if (!open) return null
  return <ConsentPrompt surface={surface} onChoose={choose} />
}

/**
 * The prompt itself, without state. Both buttons share one size and font, sit
 * side by side at equal width, and each answers in one click: "Accept" filled,
 * "No thanks" outlined in full-contrast ink (never a text link or greyed out).
 */
export function ConsentPrompt({
  surface,
  onChoose,
}: {
  surface: ConsentSurface
  onChoose: (accepted: boolean) => void
}) {
  const t = useTranslations('cookieConsent')
  const inApp = surface === 'app'
  const button = 'flex-1 justify-center cursor-pointer'
  return (
    <div
      role="dialog"
      aria-label={inApp ? t('app.title') : t('label')}
      aria-describedby="cookie-consent-body"
      data-surface={surface}
      className="fixed inset-x-3 bottom-3 z-[60] flex flex-col gap-3 rounded-[6px] border-[1.5px] border-ink bg-paper p-4 text-ink shadow-[0_4px_0_0_theme(colors.lift)] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[380px]"
    >
      {inApp && <p className="text-[14px] font-semibold leading-[1.4] text-ink">{t('app.title')}</p>}
      <p id="cookie-consent-body" className="text-[14px] leading-[1.55] text-ink-soft">
        {inApp ? t('app.body') : t('body')}{' '}
        <Link href={'/privacy#cookies' as never} className="text-ink underline underline-offset-2 hover:text-flame">
          {t('learnMore')}
        </Link>
      </p>
      <div className="flex items-stretch gap-2.5">
        <button type="button" onClick={() => onChoose(true)} className={raisedButtonClass('primary', 'sm', button)}>
          {t('accept')}
        </button>
        <button type="button" onClick={() => onChoose(false)} className={raisedButtonClass('neutral', 'sm', button)}>
          {t('reject')}
        </button>
      </div>
    </div>
  )
}

/** "Cookie settings" for the footer and the account menu: asks again so a visitor can change their mind. */
export function CookieSettingsButton({ label, className }: { label: string; className?: string }) {
  return (
    <button type="button" onClick={() => reopenCookieSettings()} className={className}>
      {label}
    </button>
  )
}
