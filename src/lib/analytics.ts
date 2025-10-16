// GA4 utility functions for testing and custom event tracking
'use client'

import { getConfig } from '@/lib/config'

declare global {
  interface Window {
    gtag: (...args: unknown[]) => void
    dataLayer: unknown[]
  }
}

export function trackEvent(eventName: string, parameters?: Record<string, unknown>) {
  const config = getConfig()
  
  // Only track events in production
  if (!config.analytics.ga4MeasurementId || typeof window === 'undefined') {
    return
  }

  if (window.gtag) {
    window.gtag('event', eventName, parameters)
  }
}

export function trackPageView(url: string, title?: string) {
  const config = getConfig()
  
  // Only track page views in production
  if (!config.analytics.ga4MeasurementId || typeof window === 'undefined') {
    return
  }

  if (window.gtag) {
    window.gtag('config', config.analytics.ga4MeasurementId, {
      page_title: title || document.title,
      page_location: url,
    })
  }
}

// Common event tracking functions
export const analytics = {
  // Track user sign up
  trackSignUp: (method: string) => {
    trackEvent('sign_up', { method })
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
