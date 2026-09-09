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
 * Google Identity Services announcing that One Tap could not get a token.
 *
 * `[GSI_LOGGER]: FedCM get() rejects with NetworkError: Error retrieving a
 * token.` It is written by Google's own script to `console.error`, so it is
 * not ours to throw and not ours to catch — and it is not a fault. It means
 * the browser had no Google credential to offer: nobody signed in, or the
 * prompt was dismissed. The page falls back to the "Continue with Google"
 * button, which is the same path a user who ignores One Tap takes anyway.
 *
 * It is worth silencing rather than tolerating because of the volume. Our own
 * weekly Ahrefs audit drives Lighthouse over every page with no Google session
 * at all, and produces one of these per page (see
 * `automation-detection.ts`) — enough to make One Tap look badly broken in
 * replays while it was working.
 *
 * Narrow on purpose, and it must stay narrow. GSI logs genuinely actionable
 * configuration errors through the same prefix — "The given origin is not
 * allowed for the given client ID" is how you find out an environment's origin
 * was never authorised — so this matches the token-retrieval rejection and
 * nothing else.
 */
export function isGoogleOneTapFedCmNoise(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return (
    message.includes('[GSI_LOGGER]') &&
    message.includes('FedCM') &&
    message.includes('rejects')
  )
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
/**
 * Next signalling an HTTP status, not a failure.
 *
 * `notFound()`, `forbidden()` and `unauthorized()` are control flow: they throw
 * so the framework can unwind the render and swap in the matching page. In
 * production that throw reaches the client as a bare "Minified React error
 * #441" (an error occurred in the Server Components render) with no message and
 * no frames, so the nearest error boundary catches it and, until this filter,
 * reported it.
 *
 * The digest is what makes it recognisable. A real server throw gets an opaque
 * hash; these get the literal `NEXT_HTTP_ERROR_FALLBACK;<status>`. Matching the
 * prefix rather than `;404` covers the sibling helpers without a second edit.
 *
 * Crawler hits on blog URLs that no longer exist produce these, while the
 * server rendered the correct localised
 * 404 and `onRequestError` — right — reported nothing. A 404 is an outcome to
 * count, never a defect to file, and this one filed against the repair loop.
 *
 * Keep it anchored to the digest. Matching on "#441" instead would swallow
 * every genuine Server Components failure, which is the one thing this boundary
 * exists to catch.
 */
export function isNextHttpFallback(error: unknown): boolean {
  if (!(error instanceof Error) || !('digest' in error)) {
    return false
  }
  const digest = (error as Error & { digest?: unknown }).digest
  return typeof digest === 'string' && digest.startsWith('NEXT_HTTP_ERROR_FALLBACK')
}

export function reportBoundaryError(
  error: unknown,
  boundary: string,
  componentStack?: string | null,
  properties?: Record<string, unknown>
): boolean {
  if (isNextInternalContextError(error) || isNextHttpFallback(error)) {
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
