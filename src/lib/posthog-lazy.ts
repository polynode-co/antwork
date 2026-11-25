import type { PostHog } from 'posthog-js'

/**
 * PostHog loads after the page has painted (#3355), without losing what came
 * before it.
 *
 * The SDK is ~119 KB gzipped, the largest script on every public page, and it
 * used to be part of the first load: downloaded and evaluated with the page's
 * own JavaScript, competing with the paint on a phone. It is now a chunk of its
 * own (`loadPostHog`), fetched once the page is shown (`after-first-paint.ts`). Three
 * things that used to happen by themselves at init now have to be carried
 * over, and this module does it:
 *
 * - the pageview, captured with the time and URL the visitor saw it at
 *   (`capturePageview`), even when the SDK arrives seconds later;
 * - the first touch: PostHog derives `$initial_current_url` and the initial
 *   UTMs from the URL at its first capture, so a visitor who moved on before it
 *   loaded would be attributed to the second page (`keepLandingAsInitialTouch`);
 * - the queue (`whenPostHogReady` in posthog-ready.ts), which already holds
 *   every other call until the SDK is up.
 */

let loading: Promise<PostHog> | null = null

/** The SDK, from its own chunk. One request per page load, however many callers. */
export function loadPostHog(): Promise<PostHog> {
  if (!loading) {
    loading = import('posthog-js').then((module) => module.default)
    loading.catch(() => {
      // error-reporting: log-only — the caller handles the rejection; this only
      // lets a later call retry a chunk that failed (offline, a deploy swapped it).
      loading = null
    })
  }
  return loading
}

/** A pageview as the visitor saw it, recorded when the route rendered. */
export interface PageviewAt {
  url: string
  pathname: string
  timestamp: Date
}

export function pageviewNow(location: Pick<Location, 'href' | 'pathname'> = window.location): PageviewAt {
  return { url: location.href, pathname: location.pathname, timestamp: new Date() }
}

/**
 * The campaign parameters PostHog reads off the URL into each event, which its
 * session channel (`$channel_type`, entry UTMs) is built from: the UTM tags and
 * the ad click ids. A subset of posthog-js's own list, the ones a visitor can
 * arrive with here.
 */
const CAMPAIGN_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'gclid',
  'gad_source',
  'gbraid',
  'wbraid',
  'fbclid',
  'msclkid',
  'twclid',
  'li_fat_id',
  'ttclid',
] as const

function campaignParamsOf(url: string): Record<string, string> {
  try {
    const params = new URL(url).searchParams
    return Object.fromEntries(CAMPAIGN_PARAMS.flatMap((key) => (params.has(key) ? [[key, params.get(key) ?? '']] : [])))
  } catch {
    // error-reporting: log-only — an unparseable URL carries no campaign.
    return {}
  }
}

/**
 * Capture a pageview that may have happened before the SDK loaded. The URL,
 * path and campaign parameters are the ones the visitor saw, not wherever they
 * are now, and the event carries the moment they saw it, so the session, its
 * channel, its order and "time on page" stay as they were when PostHog loaded
 * with the page. `$referrer` needs nothing: the SDK reads `document.referrer`,
 * which client navigation never changes.
 */
export function capturePageview(posthog: Pick<PostHog, 'capture'>, view: PageviewAt): void {
  posthog.capture(
    '$pageview',
    { $current_url: view.url, $pathname: view.pathname, ...campaignParamsOf(view.url) },
    { timestamp: view.timestamp }
  )
}

/** posthog-js's store for the first touch (`set_initial_person_info`): referrer and landing URL. */
const INITIAL_PERSON_INFO = '$initial_person_info'

/** posthog-js keeps at most this much of either in the store. */
const MAX_INFO_LENGTH = 1000

/**
 * Make the landing page, not the current one, the first touch PostHog records
 * for this browser. Call it before the SDK's first capture.
 *
 * PostHog takes `$initial_current_url`, `$initial_utm_*` and
 * `$initial_referring_domain` from `location.href` at its first capture
 * (posthog-js `set_initial_person_info`), and stores them once. Loaded with the
 * page, that was the landing page. Loaded later, a visitor who has already
 * clicked through would be recorded as landing on the second page, without the
 * UTMs the first one carried. So when the URL has moved on, this stores the
 * landing page first, in the same shape and with the same once-only rule:
 * a browser with a first touch from an earlier visit keeps it.
 */
export function keepLandingAsInitialTouch(
  posthog: Pick<PostHog, 'persistence'>,
  landing: { url: string; referrer: string } | null,
  currentUrl: string
): void {
  if (!landing || landing.url === currentUrl || !posthog.persistence) return
  posthog.persistence.register_once(
    {
      [INITIAL_PERSON_INFO]: {
        r: (landing.referrer || '$direct').substring(0, MAX_INFO_LENGTH),
        u: landing.url.substring(0, MAX_INFO_LENGTH),
      },
    },
    undefined
  )
}
