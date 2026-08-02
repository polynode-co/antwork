'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { getConfig } from '@/lib/config'
import { surfaceFor } from '@/lib/surface'
import { isPostHogReady, markPostHogReady, whenPostHogReady } from '@/lib/posthog-ready'

// Initialize PostHog component
export function PostHog() {
  const config = getConfig()
  const appEnv = config.environment

  useEffect(() => {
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

    // Initialize PostHog
    posthog.init(config.analytics.posthog.apiKey, {
      api_host: config.analytics.posthog.host,
      // Drop the browser's opaque cross-origin "Script error." at capture time.
      // When a script from another origin throws without CORS opt-in, the
      // browser hands window.onerror a synthetic error carrying no message,
      // file, line, or stack — so it can never be debugged, yet
      // capture_unhandled_errors (below) files each one as a first-class issue
      // that pollutes the inbox the signal scouts read. We now set
      // crossOrigin="anonymous" on the GSI and gtag loaders so a real
      // third-party failure arrives de-anonymised with a stack; anything still
      // reaching here as "Script error." is by definition unactionable.
      //
      // Filtered in the SDK, not in a PostHog project filter, on purpose:
      // project-level filters do not apply to raw HogQL. Same reasoning as the
      // Lighthouse user-agent block above.
      before_send: (event) => {
        if (event?.event === '$exception') {
          const list = (event.properties?.$exception_list ?? []) as Array<{
            value?: string
          }>
          const isOpaque = list.some(
            (e) => (e?.value ?? '').trim().replace(/\.$/, '') === 'Script error'
          )
          if (isOpaque) return null
        }
        return event
      },
      loaded: (posthog) => {
        if (process.env.NODE_ENV === 'development') {
          posthog.debug() // Enable debug mode in development
        }
        // Register the dimensions here, not in PostHogPageView. Registering
        // them alongside the pageview capture meant everything the SDK sends
        // on its own — autocapture, $pageleave, $web_vitals, $identify — fired
        // before the first route effect ran and carried neither. Measured over
        posthog.register({
          surface: surfaceFor(window.location.pathname),
          app_env: appEnv,
        })
        // Release any pageview that was queued before init finished
        markPostHogReady()
      },
      // Enable session replay
      session_recording: {
        maskAllInputs: true, // Mask all input fields for privacy
        maskTextSelector: '[data-ph-mask]', // Allow selective masking
        recordCrossOriginIframes: false,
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
        // Off. By volume this was the second-largest stream in
        // the project, behind only $pageview, and it answers none of the
        // questions the funnel exists to answer. Core Web Vitals are already
        // available from Search Console and PageSpeed.
        web_vitals: false,
      },
      // Only create person profiles for identified users. Left unset, the SDK
      // defaults to `always` and mints one for every anonymous marketing
      // pageview — which is why crawler pageviews showed as "users".
      // Anonymous events are still captured, and still stitch to the person on
      // identify, so funnels are unaffected.
      person_profiles: 'identified_only',
      // Capture pageviews automatically
      capture_pageview: false, // We'll handle pageviews manually for Next.js App Router
      capture_pageleave: true,
      // It also produced most of the [GSI_LOGGER] FedCM errors, because Lighthouse
      // has no Google session, which is what made One Tap look far more broken
      // than it was.
      //
      // Ahrefs' own crawler never appears here — it runs with Execute JavaScript
      // off, so posthog-js never loads for it.
      //
      // Matched case-insensitively as a substring of the user agent, so this is
      // Lighthouse's mobile emulation device ("moto g power (2022)", 412px wide).
      // Trade-off accepted: a real visitor on that phone would also be dropped.
      // Blocking at capture rather than filtering in PostHog is deliberate —
      // project-level filters do not apply to raw HogQL, which is what the
      // signal scouts read.
      custom_blocked_useragents: ['moto g power'],
    })
  }, [config.analytics.posthog.apiKey, config.analytics.posthog.host, appEnv])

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
    // same host. The seed value is set at init (see `loaded`).
    //
    // `app_env` is repeated here on purpose, even though it never changes.
    // `posthog.reset()` clears ALL super properties, and `loaded` does not run
    // again on an already-loaded SDK — so without this, any reset stripped
    // `app_env` until the next full page load. `surface` was silently immune
    // only because it happened to be re-registered here.
    posthog.register({ surface: surfaceFor(pathname), app_env: config.environment })

    posthog.capture('$pageview', {
      $current_url: window.location.href,
    })
  }, [ready, pathname, searchParams])

  return null
}






