'use client'

import Script from 'next/script'
import { getConfig } from '@/lib/config'

export function GoogleAnalytics() {
  const config = getConfig()
  
  // Only load GA4 in production environment
  if (!config.analytics.ga4MeasurementId) {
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
