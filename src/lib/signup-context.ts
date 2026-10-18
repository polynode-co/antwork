'use client'

import posthog from 'posthog-js'
import type { SignupContext } from './signup-acquisition'

/**
 * The browser half of the admin signup email's "where from" (see
 * `signup-acquisition.ts`). Reads PostHog's stored first touch, which is what
 * becomes the person's `$initial_*` properties, so the email agrees with
 * PostHog. Empty when PostHog never loaded (a blocker), which the email says.
 */
/**
 * The anonymous PostHog id this browser has been capturing under, sent with the
 * signup so the server can link it before `sign_up` (`linkAnonymousVisitor`).
 * Undefined once the browser has identified, or when PostHog never loaded.
 */
export function readAnonymousDistinctId(): string | undefined {
  try {
    if (!posthog.__loaded || posthog.get_property('$user_state') === 'identified') return undefined
    const id = posthog.get_distinct_id()
    return typeof id === 'string' && id ? id : undefined
  } catch {
    // error-reporting: log-only — without it the signup still records, only first touch can be lost.
    return undefined
  }
}

export function readSignupContext(): SignupContext {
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
  try {
    ctx.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  } catch {
    // error-reporting: log-only — a missing time zone leaves the country line as "Not captured".
  }
  return ctx
}
