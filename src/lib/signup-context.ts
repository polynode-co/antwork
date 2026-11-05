'use client'

import posthog from 'posthog-js'
import type { SignupContext } from './signup-acquisition'

/** Whether the visitor accepted the analytics cookie (cookie-banner.tsx). */
function consentGranted(): boolean {
  return posthog.__loaded && posthog.get_explicit_consent_status() === 'granted'
}

/**
 * Where this visit came from, kept in memory only: no cookie, no storage, so it
 * needs no consent. Taken on the first page of the visit (the PostHog provider
 * calls it on mount) and kept across client-side navigations; a full reload
 * starts over. It stands in for PostHog's stored first touch for a visitor who
 * said no to the cookie, whose browser PostHog keeps nothing in.
 */
let firstTouch: SignupContext | null = null

export function captureFirstTouch(): void {
  if (firstTouch || typeof window === 'undefined') return
  try {
    const here = new URL(window.location.href)
    let referringDomain: string | undefined
    try {
      const host = document.referrer ? new URL(document.referrer).host : ''
      referringDomain = host && host !== here.host ? host : '$direct'
    } catch {
      // error-reporting: log-only — an unparseable referrer is just no referrer.
      referringDomain = '$direct'
    }
    firstTouch = {
      referringDomain,
      landingUrl: here.href,
      utmSource: here.searchParams.get('utm_source') ?? undefined,
      utmMedium: here.searchParams.get('utm_medium') ?? undefined,
      utmCampaign: here.searchParams.get('utm_campaign') ?? undefined,
    }
  } catch {
    // error-reporting: log-only — a missing first touch costs one line of an internal email.
  }
}

/**
 * The anonymous PostHog id this browser has been capturing under, sent with the
 * signup so the server can link it before `sign_up` (`linkAnonymousVisitor`).
 * Undefined once the browser has identified, when PostHog never loaded, and
 * without the analytics cookie: a cookieless visitor's id is PostHog's shared
 * placeholder, and linking it would merge every cookieless visitor into one user.
 */
export function readAnonymousDistinctId(): string | undefined {
  try {
    if (!consentGranted() || posthog.get_property('$user_state') === 'identified') return undefined
    const id = posthog.get_distinct_id()
    return typeof id === 'string' && id ? id : undefined
  } catch {
    // error-reporting: log-only — without it the signup still records, only first touch can be lost.
    return undefined
  }
}

/**
 * The browser side of the signup's "where from" (see `signup-acquisition.ts`):
 * the admin email, and the `sign_up` event of a visitor without the cookie.
 * With the analytics cookie, PostHog's stored first touch, which is what
 * becomes the person's `$initial_*` properties, so the email agrees with
 * PostHog. Without it, this page load's own first touch (`captureFirstTouch`).
 */
export function readSignupContext(): SignupContext {
  if (!consentGranted()) {
    return { ...(firstTouch ?? {}), timeZone: readTimeZone() }
  }
  const ctx: SignupContext = {}
  try {
    const initial = (posthog.__loaded ? posthog.persistence?.get_initial_props() : undefined) ?? {}
    const str = (k: string) => (typeof initial[k] === 'string' ? (initial[k] as string) : undefined)
    ctx.referringDomain = str('$initial_referring_domain')
    ctx.landingUrl = str('$initial_current_url')
    ctx.utmSource = str('$initial_utm_source')
    ctx.utmMedium = str('$initial_utm_medium')
    ctx.utmCampaign = str('$initial_utm_campaign')
  } catch {
    // error-reporting: log-only — a missing channel costs one line of an internal email.
  }
  ctx.timeZone = readTimeZone()
  // Nothing stored yet (the cookie went on mid-visit and PostHog has not
  // persisted a first touch): this page load's own.
  return ctx.referringDomain || ctx.landingUrl ? ctx : { ...(firstTouch ?? {}), timeZone: ctx.timeZone }
}

function readTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    // error-reporting: log-only — a missing time zone leaves the country line as "Not captured".
    return undefined
  }
}
