'use client'

import { useEffect } from 'react'
import { isNextInternalContextError } from '@/lib/error-reporting'

/**
 * Suppresses the known Next.js internal useContext error, where Next calls
 * usePathname from inside an error boundary and React context isn't available.
 *
 * Scope matters here: PostHog session replay records console output, so anything
 * silenced in this file is invisible in replays too. The matcher lives in
 * `isNextInternalContextError` and must stay narrow enough to name the specific
 * hook — it previously matched a bare "Cannot read properties of null", which
 * silenced every ordinary null dereference in the app.
 */
export function ErrorSuppression() {
  useEffect(() => {
    const originalWarn = console.warn
    console.warn = (...args: unknown[]) => {
      if (isNextInternalContextError(args.join(' '))) {
        return
      }

      originalWarn.apply(console, args)
    }

    const originalError = console.error
    console.error = (...args: unknown[]) => {
      if (isNextInternalContextError(args.join(' '))) {
        return
      }

      originalError.apply(console, args)
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isNextInternalContextError(event.reason)) {
        event.preventDefault()
        return false
      }
    }

    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      console.warn = originalWarn
      console.error = originalError
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  return null
}
