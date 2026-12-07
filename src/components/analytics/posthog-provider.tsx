'use client'

import { useEffect } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
// Types only: the SDK itself is a separate chunk (`loadPostHog`), fetched
// once the page has painted (#3355, posthog-lazy.ts).
import type { PostHog as PostHogClient } from 'posthog-js'
import { visitorRegion, type VisitorRegion } from '@/lib/visitor-region'
import { applyRegionConsent } from '@/lib/cookie-consent'
import { getConfig } from '@/lib/config'
import { surfaceFor } from '@/lib/surface'
import { createBeforeSend } from '@/lib/posthog-before-send'
import { detectAutomation } from '@/lib/automation-detection'
import { redactUrl } from '@/lib/analytics-url-redaction'
import { isPostHogReady, markPostHogReady, whenPostHogReady } from '@/lib/posthog-ready'
import { afterFirstPaint } from '@/lib/after-first-paint'
import { capturePageview, keepLandingAsInitialTouch, loadPostHog, pageviewNow } from '@/lib/posthog-lazy'
import { captureFirstTouch, readLandingUrl } from '@/lib/signup-context'
import { notePartnerVisit } from '@/lib/partners/partner-visit'
import { installClientApiErrorTracking } from '@/lib/client-api-errors'
import { EVENTS } from '@/lib/events'

// Initialize PostHog component
export function PostHog() {
  const config = getConfig()

  useEffect(() => {
    // The visit's source, in memory, for a signup by someone who said no to
    // the cookie (PostHog keeps no `$initial_*` for them). See signup-context.ts.
    // Before the key check: the account's channel is recorded whether or not
    // analytics runs here (#3289).
    captureFirstTouch()
    // A partner link's click (#3401), whatever the analytics setup.
    notePartnerVisit()

    // Only initialize PostHog if API key is configured
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined') {
      return
    }

    // Remount after init: nothing to do, the gate is already open.
    if (isPostHogReady()) {
      return
    }

    // Load the SDK from its own chunk and initialize it once the visitor's
    // region is known too (one small same-origin request), so the first
    // pageview already carries `country` (posthog-before-send.ts). PostHog
    // drops the IP of cookieless events before its own GeoIP runs, so without
    // this, visitors who haven't accepted the cookie would have no country at
    // all. Pageviews and every other call wait for ready (posthog-ready.ts).
    const apiKey = config.analytics.posthog.apiKey
    const start = () => {
      Promise.all([loadPostHog(), visitorRegion()])
        // Init in a task of its own: evaluating the SDK's chunk and
        // initializing it back to back was one ~180 ms task on a throttled phone.
        .then(
          ([posthog, region]) =>
            new Promise<[PostHogClient, VisitorRegion]>((resolve) => setTimeout(() => resolve([posthog, region]), 0))
        )
        .then(([posthog, region]) => {
          if (posthog.__loaded) {
            // Already initialized (a remount, or the crash path): `loaded` will not fire again.
            markPostHogReady(posthog)
            return
          }
          initPostHog(posthog, apiKey, region)
        })
        .catch((error) => {
          // error-reporting: log-only — the analytics chunk did not load (ad blocker,
          // offline, a deploy replaced it); the page works without it, and there is
          // no PostHog to report to.
          console.warn('PostHog did not load:', error)
        })
    }

    // The signed-in app loads it straight away, as it always did. A public
    // page loads it once it has been shown (#3355): the SDK is the largest
    // script there, and it used to compete with the first paint on a phone.
    if (surfaceFor(window.location.pathname) === 'app') {
      start()
      return
    }
    return afterFirstPaint(start)
  }, [config.analytics.posthog.apiKey, config.analytics.posthog.host])

  return null
}

/** Exported for `posthog-first-pageview-identity.test.ts`, which runs it against the real SDK. */
export function initPostHog(posthog: PostHogClient, apiKey: string, region: VisitorRegion) {
    const config = getConfig()
    const landingUrl = readLandingUrl()
    posthog.init(apiKey, {
      api_host: config.analytics.posthog.host,
      // Required as soon as `api_host` is our own proxy domain. `api_host`
      // alone makes the SDK assume ingest and UI live together, so the toolbar
      // and replay links would point at the proxy, which serves no app.
      ui_host: config.analytics.posthog.uiHost,
      // Filters unactionable exceptions and stamps `is_automated`,
      // `is_internal` and `$release` on every event. Shared with the crash-path init in
      // `crash-reporting.ts` so both apply the same rules. See
      // `posthog-before-send.ts`.
      before_send: createBeforeSend(),
      loaded: () => {
        if (process.env.NODE_ENV === 'development') {
          posthog.debug() // Enable debug mode in development
        }
        // First, outside the consent countries: the cookie, before anything
        // is registered or captured. The opt-in resets a cookieless SDK, and
        // the queued pageview runs at `markPostHogReady` below; any later and
        // that first pageview went out cookieless, as its own visitor.
        applyRegionConsent(posthog, region)
        // Register `surface` here, not in PostHogPageView. Registering it
        // alongside the pageview capture meant everything the SDK sends on its
        // own — autocapture, $pageleave, $web_vitals, $identify — fired before
        // the first route effect ran and carried no surface.
        posthog.register({
          surface: surfaceFor(window.location.pathname),
        })
        // Before the first capture: PostHog takes its first touch from the URL
        // it sees then, and a visitor may have moved on since landing.
        keepLandingAsInitialTouch(
          posthog,
          landingUrl ? { url: landingUrl, referrer: document.referrer } : null,
          window.location.href
        )
        // Release any pageview that was queued before init finished
        markPostHogReady(posthog)
        // Every 4xx/5xx from our own /api/*, whoever made the request (#2910).
        installClientApiErrorTracking((properties) => posthog.capture(EVENTS.CLIENT_API_ERROR, properties))
      },
      // Clicks that change nothing: no navigation, no DOM change, no
      // selection (#2910). The disabled Connect button (#2903) only showed up
      // as rage clicks; a dead click is the same signal from one click.
      capture_dead_clicks: true,
      // Enable session replay, except for automated traffic (#3397): a bot's
      // events still arrive tagged `traffic_type: bot`, but a recording of it
      // is replay quota spent on nobody, and it would land in the sessions the
      // replay reviews read.
      disable_session_recording: detectAutomation().isAutomated,
      session_recording: {
        maskAllInputs: true, // Mask all input fields for privacy
        maskTextSelector: '[data-ph-mask]', // Allow selective masking
        recordCrossOriginIframes: false,
        // The replay records request URLs and the page `href` outside
        // `before_send`; posthog-js passes both through this function, so the
        // connect link's token and ids are stripped there too (#3333).
        maskCapturedNetworkRequestFn: (request) =>
          typeof request.name === 'string' ? { ...request, name: redactUrl(request.name) } : request,
      },
      // Send uncaught errors and unhandled promise rejections to Error Tracking.
      //
      // Without this, the ONLY exceptions PostHog ever saw were the handful of
      // explicit `reportHandledError` / `reportBoundaryError` calls — so a bug
      // nobody had already written a `catch` for was invisible.
      capture_exceptions: {
        capture_unhandled_errors: true,
        capture_unhandled_rejections: true,
        // Deliberately off. `reportHandledError` does console.error() AND
        // captureException() for the same failure, so capturing console errors
        // too would file every one of them twice under two fingerprints —
        // splitting the issue and breaking dedup for anything reading the inbox.
        capture_console_errors: false,
      },
      // Record console output into the replay. Individual logs truncate at 2000 chars.
      enable_recording_console_log: true,
      // Record network timing so a hung request is visible without watching the replay
      capture_performance: {
        network_timing: true,
        // On (#2910): a slow page is a bug to catch per route, which Search
        // Console and PageSpeed cannot say for the signed-in app. Limited to
        // the three Core Web Vitals to keep the event volume down.
        web_vitals: true,
        web_vitals_allowed_metrics: ['LCP', 'CLS', 'INP'],
      },
      // Create a person profile for every visitor, so acquisition attribution
      // exists at all.
      //
      // This was `identified_only`, because `always` minted a person for every
      // anonymous marketing pageview, including crawlers'. `before_send` now
      // sets `$process_person_profile: false` on automated traffic, so
      // crawlers produce events and no person.
      //
      // The reason to flip: under `identified_only` a visitor who never signs
      // up has no person, so PostHog never stamps `$initial_referring_domain` /
      // `$initial_utm_*` on anything, and there is nothing for `identify` to
      // carry onto the user at signup. That gap is why acquisition attribution had to
      // be hand-rolled into `attribution.ts` and parked on the Firestore user
      // doc. Anonymous events do stitch to the person on identify — person
      // PROPERTIES set before the profile exists do not.
      person_profiles: 'always',
      // EU consent: until the visitor accepts the cookie banner
      // (components/analytics/cookie-banner.tsx), PostHog stores nothing in the
      // browser and counts visits with its server-side cookieless hash.
      // Accepting turns on the cookie, identify and session replay; "No thanks"
      // stays cookieless. Outside the consent countries `loaded` opts in
      // without asking (applyRegionConsent). Needs cookieless tracking enabled in the PostHog project
      // settings, or the cookieless events are dropped.
      cookieless_mode: 'on_reject',
      opt_out_capturing_by_default: true,
      // Capture pageviews automatically
      capture_pageview: false, // We'll handle pageviews manually for Next.js App Router
      capture_pageleave: true,
      // No `custom_blocked_useragents`. The Lighthouse/Ahrefs block that used to
      // live here silenced that traffic at capture, which also made it
      // impossible to check afterwards, and would have silenced a real visitor
      // on the same phone. It is now a tag — see automation-detection.ts.
    })
}

// Track pageviews on route changes (use this in a client component that has access to navigation)
export function PostHogPageView() {
  const config = getConfig()
  const pathname = usePathname()
  const searchParams = useSearchParams()

  useEffect(() => {
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined') {
      return
    }

    // Recorded now, captured when the SDK is up: on a public page it loads
    // after the first paint, and a visitor may move on before it does. Each
    // pageview keeps the URL and the moment it was seen (posthog-lazy.ts); the
    // queue keeps their order. No unsubscribe on a route change, or the page
    // being left would lose its view.
    const view = pageviewNow()
    whenPostHogReady((posthog) => {
      // Re-register on every route change: `surface` flips when a visitor moves
      // between the marketing site and the product, and both are served from the
      // same host. The seed value is set at init (see `loaded`). A `reset()`
      // clears it until this runs again.
      posthog.register({ surface: surfaceFor(view.pathname) })
      capturePageview(posthog, view)
    })
  }, [config.analytics.posthog.apiKey, pathname, searchParams])

  return null
}






