'use client'

import { useCallback, useSyncExternalStore } from 'react'
import { ONBOARDING_DONE_EVENT, onboardingDoneKey, onboardingDoneLocally } from '@/lib/onboarding-questionnaire'

function localStore(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    // error-reporting: log-only — storage blocked; the profile alone decides.
    return null
  }
}

/**
 * Whether this browser has seen `userId` finish the onboarding questionnaire,
 * in this tab or another (see `onboardingDoneKey`). Re-reads when another tab
 * records it (`storage`) or this one does (`ONBOARDING_DONE_EVENT`), so a
 * questionnaire already up in a second tab goes away instead of being
 * answered again.
 */
export function useOnboardingDone(userId: string | null | undefined): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      if (typeof window === 'undefined' || !userId) return () => {}
      const onStorage = (e: StorageEvent) => {
        if (e.key === null || e.key === onboardingDoneKey(userId)) onChange()
      }
      window.addEventListener('storage', onStorage)
      window.addEventListener(ONBOARDING_DONE_EVENT, onChange)
      return () => {
        window.removeEventListener('storage', onStorage)
        window.removeEventListener(ONBOARDING_DONE_EVENT, onChange)
      }
    },
    [userId]
  )
  return useSyncExternalStore(
    subscribe,
    () => onboardingDoneLocally(userId, localStore()),
    () => false
  )
}
