'use client'

import { useEffect, useState } from 'react'
import posthog from 'posthog-js'
import { getConfig } from '@/lib/config'

/**
 * React hook to get a feature flag value
 * @param flagKey - The feature flag key
 * @returns The feature flag value (boolean, string, or undefined)
 */
export function useFeatureFlag(flagKey: string): boolean | string | undefined {
  const config = getConfig()
  const [flagValue, setFlagValue] = useState<boolean | string | undefined>(undefined)

  useEffect(() => {
    // Only check feature flags if PostHog is configured and initialized
    if (!config.analytics.posthog.apiKey || typeof window === 'undefined' || !posthog.__loaded) {
      setFlagValue(undefined)
      return
    }

    // Get feature flag value from PostHog
    const value = posthog.isFeatureEnabled(flagKey)
    setFlagValue(value ?? undefined)

    // Listen for feature flag updates
    const unsubscribe = posthog.onFeatureFlags(() => {
      const updatedValue = posthog.isFeatureEnabled(flagKey)
      setFlagValue(updatedValue ?? undefined)
    })

    return () => {
      unsubscribe()
    }
  }, [flagKey, config.analytics.posthog.apiKey])

  return flagValue
}

/**
 * Synchronously get a feature flag value
 * @param flagKey - The feature flag key
 * @returns The feature flag value (boolean, string, or undefined)
 */
export function getFeatureFlag(flagKey: string): boolean | string | undefined {
  const config = getConfig()
  
  if (!config.analytics.posthog.apiKey || typeof window === 'undefined' || !posthog.__loaded) {
    return undefined
  }

  return posthog.isFeatureEnabled(flagKey) ?? undefined
}

/**
 * Check if a feature flag is enabled (returns boolean)
 * @param flagKey - The feature flag key
 * @returns true if the feature flag is enabled, false otherwise
 */
export function isFeatureEnabled(flagKey: string): boolean {
  const flagValue = getFeatureFlag(flagKey)
  
  // If flag value is a string, check if it's truthy
  if (typeof flagValue === 'string') {
    return flagValue !== '' && flagValue !== 'false' && flagValue !== '0'
  }
  
  // If flag value is boolean, return it directly
  return flagValue === true
}

/**
 * React hook specifically for boolean feature flags
 * @param flagKey - The feature flag key
 * @returns true if the feature flag is enabled, false otherwise
 */
export function useFeatureFlagEnabled(flagKey: string): boolean {
  const flagValue = useFeatureFlag(flagKey)
  
  if (typeof flagValue === 'string') {
    return flagValue !== '' && flagValue !== 'false' && flagValue !== '0'
  }
  
  return flagValue === true
}






