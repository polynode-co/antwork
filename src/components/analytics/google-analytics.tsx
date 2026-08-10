'use client'

import { useEffect, useState } from 'react'
import Script from 'next/script'
import { getConfig } from '@/lib/config'
import { detectAutomation } from '@/lib/automation-detection'

export function GoogleAnalytics() {
  const config = getConfig()

  // Automated traffic is DROPPED here, not tagged — the opposite of what we do
  // in PostHog. GA4 has no equivalent of PostHog's `$virt_is_bot`, and no raw
  // query layer, so a tag on a GA4 hit could never be read back or excluded
  // after the fact. Not loading the script at all also takes out the `gtag`
  // pageview config below and every `trackEvent` dispatch in analytics.ts,
  // which checks `window.gtag` before sending.
  //
  // Gated on an effect rather than inline, because `detectAutomation()` needs a
  // browser and this component is server-rendered too. Returning the script on
  // the server and null on the client is a hydration mismatch. Costs nothing:
  // `afterInteractive` already defers loading until after hydration.
  const [allowed, setAllowed] = useState(false)
  useEffect(() => {
    if (!detectAutomation().isAutomated) {
      setAllowed(true)
    }
  }, [])

  // Only load GA4 in production environment
  if (!config.analytics.ga4MeasurementId || !allowed) {
    return null
  }

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${config.analytics.ga4MeasurementId}`}
        strategy="afterInteractive"
        // De-anonymise errors thrown by Google's cross-origin gtag script.
        // Without CORS opt-in they surface as the opaque, stackless "Script
        // error."; gtag serves the right headers, so this yields a real stack.
        crossOrigin="anonymous"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${config.analytics.ga4MeasurementId}', {
            page_title: document.title,
            page_location: window.location.href,
          });
        `}
      </Script>
    </>
  )
}
