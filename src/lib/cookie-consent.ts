/**
 * The cookie question: when to ask it, and what an answer does.
 *
 * Kept apart from the React component (`components/analytics/cookie-banner.tsx`)
 * so the timing and the persistence rules can be tested without a browser.
 *
 * The rules this holds, from Spain's AEPD cookie guide (2023) and the EDPB
 * deceptive-design guidelines:
 * - Nothing changes before an answer. PostHog stays cookieless
 *   (`cookieless_mode: 'on_reject'` + `opt_out_capturing_by_default` in
 *   `posthog-provider.tsx`) until "Accept", so asking a few seconds later loses
 *   no data and sets no cookie.
 * - One question per visitor. An answer, either one, is stored by PostHog and
 *   the prompt is not shown again until the visitor opens "Cookie settings".
 * - Rejecting is one click, same as accepting.
 */
import { EVENTS } from '@/lib/events'

/** Where the question was answered, so the two can be compared in PostHog. */
export type ConsentSurface = 'banner' | 'app'

/** The slice of the PostHog client this needs; a fake in tests. */
export interface ConsentClient {
  get_explicit_consent_status(): 'granted' | 'denied' | 'pending'
  opt_in_capturing(options?: { captureEventName?: false | null }): void
  opt_out_capturing(): void
  capture(event: string, properties?: Record<string, unknown>): unknown
}

/** Show the public banner this long after load if the visitor has not interacted. */
export const CONSENT_DELAY_MS = 5000

/** What counts as a first interaction. */
const ENGAGE_EVENTS = ['scroll', 'pointerdown', 'keydown'] as const

/** Dispatched on `window` by "Cookie settings" to ask again. */
export const COOKIE_SETTINGS_EVENT = 'antwork:cookie-settings'

/** True while the visitor has given no answer. */
export function needsConsentAnswer(client: Pick<ConsentClient, 'get_explicit_consent_status'>): boolean {
  return client.get_explicit_consent_status() === 'pending'
}

/**
 * Outside the countries that require consent the cookie goes on without
 * asking. The SDK's own `loaded` calls this, before it registers anything and
 * before the ready gate releases the queued pageview (`posthog-provider.tsx`),
 * so that visitor's first pageview already carries the persisted identity.
 *
 * Order matters twice: an opt-in from cookieless resets the SDK (posthog-js
 * `opt_in_capturing`), which drops super properties and the stored first touch
 * registered before it, and a pageview captured before it is cookieless and
 * never joins the person the visitor becomes. A visitor who has answered, or
 * who is in a consent country, is left as they are.
 */
export function applyRegionConsent(
  client: Pick<ConsentClient, 'get_explicit_consent_status' | 'opt_in_capturing'>,
  region: { consent: boolean }
): void {
  if (!region.consent && needsConsentAnswer(client)) client.opt_in_capturing({ captureEventName: false })
}

/**
 * Run `onEngage` once: on the first scroll, pointer press or key press, or after
 * `delayMs`, whichever comes first. Returns a cleanup that cancels it.
 */
export function whenVisitorEngages(
  target: Pick<Window, 'addEventListener' | 'removeEventListener'>,
  onEngage: () => void,
  delayMs: number = CONSENT_DELAY_MS
): () => void {
  let done = false
  const fire = () => {
    if (done) return
    done = true
    stop()
    onEngage()
  }
  const timer = setTimeout(fire, delayMs)
  const stop = () => {
    clearTimeout(timer)
    for (const name of ENGAGE_EVENTS) target.removeEventListener(name, fire, true)
  }
  for (const name of ENGAGE_EVENTS) target.addEventListener(name, fire, { capture: true, passive: true })
  return () => {
    done = true
    stop()
  }
}

/**
 * Apply an answer and count it. Captured after the switch, so a "No thanks" is
 * still counted (cookieless).
 */
export function recordConsentChoice(
  client: ConsentClient,
  accepted: boolean,
  surface: ConsentSurface,
  page: string
): void {
  if (accepted) client.opt_in_capturing({ captureEventName: false })
  else client.opt_out_capturing()
  client.capture(EVENTS.COOKIE_CONSENT_CHOSEN, {
    choice: accepted ? 'accepted' : 'rejected',
    surface,
    page,
  })
}

/** Ask the question again, from "Cookie settings". */
export function reopenCookieSettings(target: Pick<Window, 'dispatchEvent'> = window): void {
  target.dispatchEvent(new Event(COOKIE_SETTINGS_EVENT))
}
