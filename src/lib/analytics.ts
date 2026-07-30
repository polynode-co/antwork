// Analytics utility functions for GA4 and PostHog
'use client'

import { getConfig } from '@/lib/config'
import posthog from 'posthog-js'
import { whenPostHogReady } from '@/lib/posthog-ready'

declare global {
  interface Window {
    gtag: (...args: unknown[]) => void
    dataLayer: unknown[]
  }
}

// Extend PostHog type to include internal __loaded property
declare module 'posthog-js' {
  interface PostHog {
    __loaded: boolean
  }
}

export function trackEvent(eventName: string, parameters?: Record<string, unknown>) {
  const config = getConfig()

  // Track to GA4 if configured
  if (config.analytics.ga4MeasurementId && typeof window !== 'undefined' && window.gtag) {
    window.gtag('event', eventName, parameters)
  }

  // Track to PostHog if configured. Queue rather than drop when the SDK has not
  // finished initializing — events fired during auth resolution and app startup
  // were racing init and being lost.
  if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
    whenPostHogReady(() => posthog.capture(eventName, parameters))
  }
}

export function trackPageView(url: string, title?: string) {
  const config = getConfig()
  
  // Track to GA4 if configured
  if (config.analytics.ga4MeasurementId && typeof window !== 'undefined' && window.gtag) {
    window.gtag('config', config.analytics.ga4MeasurementId, {
      page_title: title || document.title,
      page_location: url,
    })
  }

  // Track to PostHog if configured (PostHogPageView handles route-change pageviews, but this allows manual tracking)
  if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
    const pageTitle = title || document.title
    whenPostHogReady(() =>
      posthog.capture('$pageview', {
        $current_url: url,
        page_title: pageTitle,
      })
    )
  }
}

// Common event tracking functions
export const analytics = {
  // Track user sign up
  trackSignUp: (method: string, properties?: Record<string, unknown>) => {
    trackEvent('sign_up', { method, ...properties })
  },
  
  // Track user login
  trackLogin: (method: string) => {
    trackEvent('login', { method })
  },
  
  // Track purchase
  trackPurchase: (value: number, currency: string = 'USD', transactionId: string) => {
    trackEvent('purchase', {
      value,
      currency,
      transaction_id: transactionId,
    })
  },
  
  // Track custom business events
  trackCustomEvent: (eventName: string, parameters?: Record<string, unknown>) => {
    trackEvent(eventName, parameters)
  },
  
  // Track page views manually (useful for SPA navigation)
  trackPageView: (url: string, title?: string) => {
    trackPageView(url, title)
  }
}

// PostHog-specific utilities
/**
 * Every call here queues until the SDK is up rather than dropping.
 *
 * Identity calls happen while auth resolves, which is before the provider's
 * init effect has finished more often than not. Dropping `identify` breaks the
 * anonymous-to-known link for that session: fewer `$identify` people than
 * logins.
 * Queued tasks run in the order they were registered, so a reset that precedes
 * an identify still precedes it when they fire.
 */
export const posthogAnalytics = {
  // Identify a user in PostHog
  identify: (userId: string, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.identify(userId, properties))
    }
  },

  // Reset user identification (on logout)
  reset: () => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.reset())
    }
  },

  // Set user properties
  setPersonProperties: (properties: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.setPersonProperties(properties))
    }
  },

  // Group users (for multi-tenant/organization tracking)
  group: (groupType: string, groupKey: string, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.group(groupType, groupKey, properties))
    }
  },

  // Report a caught exception to PostHog Error Tracking.
  // Queues until the SDK is up: auth and startup failures are exactly the ones
  // that happen before init, and dropping them is why Error Tracking sat empty.
  captureException: (error: unknown, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.captureException(error, properties))
    }
  }
}

/**
 * Activation milestones.
 *
 * signup -> connect an account -> create a post -> publish it is the path a
 * trial user has to walk before Antwork is worth anything to them. Until these
 * fired there was no way to see where people fall out of it: the funnel had to
 * be inferred from pathnames, which cannot distinguish "opened compose" from
 * "actually posted".
 *
 * Names are deliberately past-tense and product-level, not UI-level, so they
 * survive a redesign of the screens that emit them.
 */
export const activation = {
  socialAccountConnected: (platform: string, properties?: Record<string, unknown>) => {
    trackEvent('social_account_connected', { platform, ...properties })
  },

  postCreated: (properties?: Record<string, unknown>) => {
    trackEvent('post_created', properties)
  },

  postPublished: (properties?: Record<string, unknown>) => {
    trackEvent('post_published', properties)
  },
}

/**
 * Report a user-facing flow that failed or hung.
 *
 * Silent hangs (a spinner that never resolves, a fetch that never returns) throw
 * nothing, so Error Tracking will never see them. This gives those failures a
 * named, queryable event so they can be found without watching a replay.
 */
export function trackFlowFailure(
  flow: string,
  reason: string,
  properties?: Record<string, unknown>
) {
  trackEvent('client_flow_failed', { flow, reason, ...properties })
}
