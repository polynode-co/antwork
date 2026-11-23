'use client'

import posthog from 'posthog-js'
import type { SignupContext } from './signup-acquisition'
import { carryFromUrl, encodeCarry, utmFromUrl } from './acquisition-carry'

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

/**
 * What a sign-in link brought from the browser that asked for it (`ft`, see
 * `acquisition-carry.ts`): the magic link often opens in another browser, or
 * a mail app's, which has never seen where the person came from.
 */
let carried: { first?: SignupContext; last?: SignupContext } | null = null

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
    // UTM tags from the page, or from the page it is sending them on to:
    // an email link to `/login?returnUrl=/pricing?utm_campaign=…`.
    const utm = utmFromUrl(here.href)
    firstTouch = {
      referringDomain,
      landingUrl: here.href,
      utmSource: utm.utm_source,
      utmMedium: utm.utm_medium,
      utmCampaign: utm.utm_campaign,
      utmContent: utm.utm_content,
    }
    carried = carryFromUrl(here.href)
  } catch {
    // error-reporting: log-only — a missing first touch costs one line of an internal email.
  }
}

/**
 * The visit the sign-up happens in: what the sign-in link carried from the
 * browser that asked for it, else this page load's own. The server records it
 * as the account's last touch (`buildAcquisition`).
 */
export function readLastTouch(): SignupContext {
  return { ...(carried?.last ?? firstTouch ?? {}) }
}

/**
 * The `ft` to put on a sign-in link (`sendSignInLink`): this browser's first
 * touch and this visit's, so the browser that opens the link can send them
 * with the sign-up. Empty when there is nothing to carry.
 */
export function signInLinkCarry(): string {
  // The time zone does not travel: the browser that opens the link has its own.
  return encodeCarry(readSignupContext(), readLastTouch())
}

/**
 * The email or ad campaign behind this visit, for `pro_checkout_started`: the
 * page's own `utm_campaign` (kept through sign-in by `carryUtm`), else the
 * visit's. Undefined when none is known.
 */
export function readCampaign(): string | undefined {
  if (typeof window === 'undefined') return undefined
  try {
    return utmFromUrl(window.location.href).utm_campaign ?? readLastTouch().utmCampaign
  } catch {
    // error-reporting: log-only — no campaign is the common case.
    return undefined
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
  // A sign-in link's carried first touch is older than anything this browser
  // knows: here, the first page was the link itself.
  if (carried?.first) {
    return { ...carried.first, timeZone: readTimeZone() }
  }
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
    ctx.utmContent = str('$initial_utm_content')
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
