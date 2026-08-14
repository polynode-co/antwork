'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { getConfig } from '@/lib/config'
import { surfaceFor } from '@/lib/surface'
import { detectAutomation } from '@/lib/automation-detection'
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
            type?: string
            value?: string
          }>
          const isOpaque = list.some(
            (e) => (e?.value ?? '').trim().replace(/\.$/, '') === 'Script error'
          )
          if (isOpaque) return null

          // Drop the client's own webpack chunk-load failure. A slow network
          // (the "timeout" variant) or a chunk file swapped out by a Cloud Run
          // deploy under a tab that stayed open makes an already-loaded page ask
          // for a chunk it can no longer fetch. The stack is pure framework, a
          // reload recovers the user, and no line of our code can prevent it —
          // yet capture_unhandled_rejections (below) files each one as a
          // first-class issue that the signal scouts read.
          //
          // Match on the type, never the message: the message carries the chunk
          // id, so matching it would put that id into the fingerprint and file a
          // fresh issue per chunk. Same treatment as "Script error." above.
          const isChunkLoad = list.some((e) => e?.type === 'ChunkLoadError')
          if (isChunkLoad) return null

          // Drop the browser's aborted-request rejection. When the user
          // navigates away, the browser cancels the in-flight fetch and rejects
          // with a DOMException reading "AbortError: The user aborted a
          // request." capture_unhandled_rejections (below) files it, but
          // isNetworkFailure in client-failure.ts already classifies AbortError
          // as a product event, not a defect — the request never happened, the
          // event carries no stack, and no line of our code can act on it.
          //
          // Match on the value prefix, not the type: the type is DOMException,
          // so a type match would miss it. The message is constant and carries
          // no id, so the fingerprint stays stable. Same treatment as
          // "Script error." and ChunkLoadError above.
          const isAborted = list.some((e) =>
            (e?.value ?? '').startsWith('AbortError')
          )
          if (isAborted) return null
        }

        // Tag automated traffic, do NOT drop it. See automation-detection.ts for
        // why, and for what this replaces.
        //
        // Stamped here rather than via posthog.register() on purpose. A super
        // property is cleared by posthog.reset() and `loaded` does not run again
        // on an already-loaded SDK, which is exactly how `app_env` went missing
        // for whole sessions (analytics.ts:115-124). before_send runs on every
        // event unconditionally, including the ones the SDK sends itself before
        // any effect of ours has fired.
        //
        // Both properties are stamped on every event, never just on bots. If
        // only bots carried them, a null would mean "human OR captured before
        // this shipped", and this project has already been burned twice by a
        // filter whose rollout boundary was invisible in the data. It also puts
        // both into the project taxonomy on day one — `$virt_is_bot` is absent
        // from it, and every query against that property warns as a result.
        if (event) {
          const automation = detectAutomation()
          event.properties = {
            ...event.properties,
            is_automated: automation.isAutomated,
            automation_reason: automation.reason,
            // The deploy this came from. Stamped here for the same reason as
            // the two above — `posthog.register()` is cleared by `reset()`.
            //
            // Browser events carried no release at all until now, and a comment
            // in `server-error-reporting.ts` asserted they did: the source-map
            // upload stamps a `releaseVersion` on the SYMBOL SET, which is what
            // makes frames de-minify, but it never touches the event. So an
            // issue could not be tied to the commit that introduced it.
            // Symbolication does not depend on this — that matches on chunk ids.
            $release: process.env.NEXT_PUBLIC_COMMIT_SHA,
          }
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
      // No `custom_blocked_useragents`. The Lighthouse/Ahrefs block that used to
      // live here silenced that traffic at capture, which also made it
      // impossible to check afterwards, and would have silenced a real visitor
      // on the same phone. It is now a tag — see automation-detection.ts.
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






