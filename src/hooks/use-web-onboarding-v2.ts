'use client'

import { useEffect, useState } from 'react'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { WEB_ONBOARDING_V2_FLAG, webOnboardingV2On } from '@/lib/web-onboarding'

/**
 * How long Connections waits for PostHog's answer before showing the
 * questionnaire: a blocked or slow PostHog must not hold a new account on a
 * spinner.
 */
const FLAG_WAIT_MS = 2500

/**
 * The `web-onboarding-v2` flag for this browser's person: `null` while PostHog
 * has not answered (and the wait is not over), then true or false. Off when
 * PostHog never loads, which is the flow from before.
 */
export function useWebOnboardingV2(enabled: boolean): boolean | null {
  const [on, setOn] = useState<boolean | null>(null)
  useEffect(() => {
    if (!enabled) return
    let stopFlags: (() => void) | undefined
    const timer = window.setTimeout(() => setOn((v) => v ?? false), FLAG_WAIT_MS)
    const stopWaiting = whenPostHogReady((posthog) => {
      // Runs now when the flags are already loaded, and again on a reload.
      stopFlags = posthog.onFeatureFlags(() => {
        window.clearTimeout(timer)
        // The first answer holds: a flag reload must not swap one flow for
        // the other under someone mid-way through it.
        setOn((v) => v ?? webOnboardingV2On(posthog.getFeatureFlag(WEB_ONBOARDING_V2_FLAG)))
      })
    })
    return () => {
      window.clearTimeout(timer)
      stopWaiting()
      stopFlags?.()
    }
  }, [enabled])
  return on
}
