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

    // Register before capturing so this pageview, and every event after it,
    // carries the surface it happened on.
    posthog.register({ surface: surfaceFor(pathname) })

    posthog.capture('$pageview', {
      $current_url: window.location.href,
    })
  }, [ready, pathname, searchParams])

  return null
}






