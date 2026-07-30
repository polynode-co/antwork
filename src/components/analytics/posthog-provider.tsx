'use client'

import { useEffect, useState } from 'react'
import { usePathname, useSearchParams } from 'next/navigation'
import posthog from 'posthog-js'
import { getConfig } from '@/lib/config'
import { surfaceFor } from '@/lib/surface'

/**
 * Readiness gate between <PostHog> (which initializes the SDK) and
 * <PostHogPageView> (which captures pageviews).
 *
 * These are separate components and <PostHogPageView> sits inside a Suspense
 * boundary, so their effects can run in either order. PostHogPageView used to
 * check `posthog.__loaded` once and silently drop the pageview when init hadn't
 * happened yet. That produced persons carrying $web_vitals but no $pageview —
 * which made
 * every person-based count untrustworthy.
 *
 * Module-level rather than context because the SDK it guards is a module
 * singleton too, and a missed pageview must not depend on render order.
 */
let posthogReady = false
const readyWaiters = new Set<() => void>()

function markPostHogReady() {
  posthogReady = true
  readyWaiters.forEach((notify) => notify())
  readyWaiters.clear()
}

/** Calls back immediately if the SDK is already up, otherwise once it is. */
function onPostHogReady(notify: () => void): () => void {
  if (posthogReady) {
    notify()
    return () => {}
  }
  readyWaiters.add(notify)
  return () => readyWaiters.delete(notify)
}

// Initialize PostHog component
export function PostHog() {
  const config = getConfig()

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
      loaded: (posthog) => {
        if (process.env.NODE_ENV === 'development') {
          posthog.debug() // Enable debug mode in development
        }
        // Release any pageview that was queued before init finished
        markPostHogReady()
      },
      // Enable session replay
      session_recording: {
        maskAllInputs: true, // Mask all input fields for privacy
        maskTextSelector: '[data-ph-mask]', // Allow selective masking
        recordCrossOriginIframes: false,
      },
      // Record console output into the replay. Individual logs truncate at 2000 chars.
      enable_recording_console_log: true,
      // Record network timing so a hung request is visible without watching the replay
      capture_performance: {
        network_timing: true,
        web_vitals: true,
      },
      // Capture pageviews automatically
      capture_pageview: false, // We'll handle pageviews manually for Next.js App Router
      capture_pageleave: true,
    })
  }, [config.analytics.posthog.apiKey, config.analytics.posthog.host])

  return null
}

// Track pageviews on route changes (use this in a client component that has access to navigation)
export function PostHogPageView() {
  const config = getConfig()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [ready, setReady] = useState(posthogReady)

  // Wait for init rather than dropping the pageview when it hasn't happened yet
  useEffect(() => {
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined') {
      return
    }
    return onPostHogReady(() => setReady(true))
  }, [config.analytics.posthog.apiKey])

  useEffect(() => {
    if (!ready || typeof window === 'undefined') {
      return
    }

    // Register before capturing so this pageview, and every event after it,
    // carries the surface it happened on.
    posthog.register({ surface: surfaceFor(pathname) })

    posthog.capture('$pageview', {
      $current_url: window.location.href,
    })
  }, [ready, pathname, searchParams])

  return null
}






