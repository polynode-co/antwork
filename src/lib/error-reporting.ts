'use client'

import { posthogAnalytics } from '@/lib/analytics'

/**
 * Next.js internal frames. Used to confirm a context error really originated
 * inside Next's own code rather than in our components.
 */
const NEXT_INTERNAL_FRAME = /next[/\\]dist[/\\]/

/**
 * Matches ONLY the known Next.js false positive: Next calling `usePathname` /
 * `useContext` from inside an error boundary, where React context isn't available.
 *
 * This predicate deliberately requires the message to name one of those hooks.
 * It used to also match a bare "Cannot read properties of null", which matches
 * any ordinary null dereference — that swallowed real bugs app-wide and kept them
 * out of PostHog entirely. Never widen this back to a bare null-deref match.
 */
export function isNextInternalContextError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')

  const namesContextHook =
    message.includes('useContext') || message.includes('usePathname')
  if (!namesContextHook) {
    return false
  }

  // When a stack is available, require it to point at Next's own code.
  const stack = error instanceof Error ? error.stack ?? '' : ''
  return stack === '' || NEXT_INTERNAL_FRAME.test(stack)
}

/**
 * Report an error that was caught and handled, rather than one that reached an
 * error boundary.
 *
 * Most real failures in this app never throw past a `catch` — they log to the
 * console and show a toast. Those were invisible to Error Tracking while being
 * plainly visible in replay console logs (`createUserProfile` failing with
 * "Missing or insufficient permissions", for one).
 *
 * `scope` is the grouping key, so keep it stable and dotted (`auth.create_user_profile`).
 * Do not interpolate ids or messages into it.
 */
export function reportHandledError(
  error: unknown,
  scope: string,
  properties?: Record<string, unknown>
): void {
  console.error(`[${scope}]`, error)
  posthogAnalytics.captureException(error, {
    scope,
    handled: true,
    ...properties,
  })
}

/**
 * Report an error caught by an error boundary.
 *
 * Returns false when the error was the known Next.js false positive and was
 * intentionally ignored, true when it was a real error and got reported. Callers
 * use the return value to decide whether to render their fallback UI.
 */
export function reportBoundaryError(
  error: unknown,
  boundary: string,
  componentStack?: string | null,
  properties?: Record<string, unknown>
): boolean {
  if (isNextInternalContextError(error)) {
    return false
  }

  // Next replaces a server-thrown error's message with an opaque `digest` in
  // production. Carrying it through is what lets a client-side $exception be
  // matched to the server-side error that actually caused it — without it the
  // two are unrelatable and the client event says only "an error occurred".
  const digest =
    error instanceof Error && 'digest' in error
      ? (error as Error & { digest?: string }).digest
      : undefined

  console.error(`[${boundary}] caught an error:`, error)
  posthogAnalytics.captureException(error, {
    boundary,
    ...(componentStack ? { componentStack } : {}),
    ...(digest ? { digest } : {}),
    ...properties,
  })

  return true
}
