'use client'

import React from 'react'
import posthog from 'posthog-js'
import { getConfig } from '@/lib/config'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { LANDING_FLAG, type LandingVariant } from '@/lib/experiments/landing-v4'

/**
 * Reports which landing arm this visitor saw, as the `$feature_flag_called`
 * event a PostHog experiment counts as exposure. Sent from the browser so it
 * lands on the visitor's own person, which is where their later `/login`
 * view and `sign_up` land too. Also registered as `$feature/landing-v4`, so
 * every later event in the session carries the arm.
 *
 * Rendered only for visitors the proxy put in the experiment.
 */
export function LandingExposure({ variant }: { variant: LandingVariant }) {
  React.useEffect(() => {
    if (!getConfig().analytics.posthog.apiKey) return
    whenPostHogReady(() => {
      posthog.register({ [`$feature/${LANDING_FLAG}`]: variant })
      posthog.capture('$feature_flag_called', {
        $feature_flag: LANDING_FLAG,
        $feature_flag_response: variant,
      })
    })
  }, [variant])
  return null
}

/**
 * A zero-height marker that fires `landing_section_viewed` the first time it
 * enters the viewport. Placed at the top of a section in both arms.
 */
export function SectionSeen({ section }: { section: 'pricing' | 'faq' }) {
  const ref = React.useRef<HTMLDivElement>(null)

  React.useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        trackEvent(EVENTS.LANDING_SECTION_VIEWED, { section })
        observer.disconnect()
      }
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [section])

  return <div ref={ref} aria-hidden className="h-px w-full" />
}
