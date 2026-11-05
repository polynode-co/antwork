'use client'

import { useEffect, useState } from 'react'
import { useTranslations } from 'next-intl'
import posthog from 'posthog-js'
import { Link } from '@/i18n/routing'
import { raisedButtonClass } from '@/components/ui/raised-button'
import { EVENTS } from '@/lib/events'
import { whenPostHogReady } from '@/lib/posthog-ready'

/** Fired by "Cookie settings" in the footer to ask again. */
const REOPEN = 'antwork:cookie-settings'

/**
 * The cookie banner. PostHog runs cookieless until the visitor chooses
 * (`posthog-provider.tsx`: `cookieless_mode: 'on_reject'` with opt-out by
 * default), so visits are counted either way. "Accept" turns on PostHog's
 * cookie, which links visits across days and enables identify and session
 * replay. Each choice is captured as `cookie_consent_chosen`, so the accept rate
 * is a PostHog insight.
 *
 * Shown only to visitors in countries that require consent
 * (`/api/consent-region`); elsewhere the cookie goes on without asking. Never
 * shown when PostHog isn't configured, since then there is no cookie to ask about.
 */
export function CookieBanner() {
  const t = useTranslations('cookieConsent')
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    const stop = whenPostHogReady(() => {
      if (posthog.get_explicit_consent_status() !== 'pending') return
      // Only where the law asks for consent (lib/consent-region.ts). If the
      // check fails, ask.
      fetch('/api/consent-region', { cache: 'no-store' })
        .then((r) => r.json() as Promise<{ consent: boolean }>)
        .catch(() => {
          // error-reporting: log-only — an unanswered region check asks, which is the safe side.
          return { consent: true }
        })
        .then(({ consent }) => {
          if (cancelled) return
          if (consent) setOpen(true)
          else posthog.opt_in_capturing({ captureEventName: false })
        })
    })
    const reopen = () => setOpen(true)
    window.addEventListener(REOPEN, reopen)
    return () => {
      cancelled = true
      stop()
      window.removeEventListener(REOPEN, reopen)
    }
  }, [])

  const choose = (accepted: boolean) => {
    if (accepted) posthog.opt_in_capturing({ captureEventName: false })
    else posthog.opt_out_capturing()
    // After the switch, so a "No thanks" is still counted (cookieless).
    posthog.capture(EVENTS.COOKIE_CONSENT_CHOSEN, {
      choice: accepted ? 'accepted' : 'rejected',
      page: window.location.pathname,
    })
    setOpen(false)
  }

  if (!open) return null
  return (
    <div
      role="dialog"
      aria-labelledby="cookie-banner-title"
      aria-describedby="cookie-banner-body"
      className="fixed inset-x-3 bottom-3 z-[60] flex flex-col gap-3 rounded-[6px] border-[1.5px] border-ink bg-paper p-5 text-ink shadow-[0_4px_0_0_theme(colors.lift)] sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-[400px]"
    >
      <p id="cookie-banner-title" className="font-mono text-[11px] font-semibold uppercase tracking-[1.4px] text-ink-warm">
        {t('title')}
      </p>
      <p id="cookie-banner-body" className="text-[14px] leading-[1.55] text-ink-soft">
        {t('body')}{' '}
        <Link href={'/privacy#cookies' as never} className="text-ink underline underline-offset-2 hover:text-flame">
          {t('learnMore')}
        </Link>
      </p>
      <div className="flex items-center gap-2.5 pt-1">
        <button type="button" onClick={() => choose(true)} className={raisedButtonClass('primary', 'sm', 'cursor-pointer')}>
          {t('accept')}
        </button>
        <button type="button" onClick={() => choose(false)} className={raisedButtonClass('neutral', 'sm', 'cursor-pointer')}>
          {t('reject')}
        </button>
      </div>
    </div>
  )
}

/** "Cookie settings" for the footer: shows the banner again so a visitor can change their mind. */
export function CookieSettingsButton({ label, className }: { label: string; className?: string }) {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(REOPEN))} className={className}>
      {label}
    </button>
  )
}
