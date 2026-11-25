'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { visitorRegion } from '@/lib/visitor-region'
import { getConfig } from '@/lib/config'
import { surfaceFor } from '@/lib/surface'
import { createBeforeSend } from '@/lib/posthog-before-send'
import { redactUrl } from '@/lib/analytics-url-redaction'
import { isPostHogReady, markPostHogReady, whenPostHogReady } from '@/lib/posthog-ready'
import { captureFirstTouch } from '@/lib/signup-context'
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

    // Only initialize PostHog if API key is configured
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined') {
      return
    }

    // Check if PostHog is already initialized
    if (posthog.__loaded) {
      // Remount without a fresh init means `loaded` will not fire again
      markPostHogReady()
      return
    }

    // Initialize PostHog once the visitor's region is known (one small
    // same-origin request), so the first pageview already carries `country`
    // (posthog-before-send.ts). PostHog drops the IP of cookieless events
    // before its own GeoIP runs, so without this, visitors who haven't accepted
    // the cookie would have no country at all. Pageviews wait for ready.
    const apiKey = config.analytics.posthog.apiKey
    void visitorRegion().then(() => {
      if (posthog.__loaded) return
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
      loaded: (posthog) => {
        if (process.env.NODE_ENV === 'development') {
          posthog.debug() // Enable debug mode in development
        }
        // Register `surface` here, not in PostHogPageView. Registering it
        // alongside the pageview capture meant everything the SDK sends on its
        // own — autocapture, $pageleave, $web_vitals, $identify — fired before
        // the first route effect ran and carried no surface.
        posthog.register({
          surface: surfaceFor(window.location.pathname),
        })
        // Release any pageview that was queued before init finished
        markPostHogReady()
        // Every 4xx/5xx from our own /api/*, whoever made the request (#2910).
        installClientApiErrorTracking((properties) => posthog.capture(EVENTS.CLIENT_API_ERROR, properties))
      },
      // Clicks that change nothing: no navigation, no DOM change, no
      // selection (#2910). The disabled Connect button (#2903) only showed up
      // as rage clicks; a dead click is the same signal from one click.
      capture_dead_clicks: true,
      // Enable session replay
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
      // anonymous marketing pageview and crawler pageviews read as "users".
      //
      // The reason to flip: under `identified_only` a visitor who never signs
      // up has no person, so PostHog never stamps `$initial_referring_domain` /
      // `$initial_utm_*` on anything, and there is nothing for `identify` to
      // carry onto the user at signup. So no person records
      // carried an initial referrer, while people
      // be hand-rolled into `attribution.ts` and parked on the Firestore user
      // doc. Anonymous events do stitch to the person on identify — person
      // PROPERTIES set before the profile exists do not.
      person_profiles: 'always',
      // EU consent: until the visitor accepts the cookie banner
      // (components/analytics/cookie-banner.tsx), PostHog stores nothing in the
      // browser and counts visits with its server-side cookieless hash.
      // Accepting turns on the cookie, identify and session replay; "No thanks"
      // stays cookieless. Outside the consent countries the banner opts in
      // without asking. Needs cookieless tracking enabled in the PostHog project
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
    })
  }, [config.analytics.posthog.apiKey, config.analytics.posthog.host])

  return null
}

// Track pageviews on route changes (use this in a client component that has access to navigation)
export function PostHogPageView() {
  const config = getConfig()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [ready, setReady] = useState(isPostHogReady)

  // Wait for init rather than dropping the pageview when it hasn't happened yet
  useEffect(() => {
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined') {
      return
    }
    return whenPostHogReady(() => setReady(true))
  }, [config.analytics.posthog.apiKey])

  useEffect(() => {
    if (!ready || typeof window === 'undefined') {
      return
    }

    // Re-register on every route change: `surface` flips when a visitor moves
    // between the marketing site and the product, and both are served from the
    // same host. The seed value is set at init (see `loaded`). A `reset()`
    // clears it until this runs again.
    posthog.register({ surface: surfaceFor(pathname) })

    posthog.capture('$pageview', {
      $current_url: window.location.href,
    })
  }, [ready, pathname, searchParams])

  return null
}






