'use client'

import { posthogAnalytics, trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'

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

/** True for the browser's "the request never happened" shapes. */
export function isNetworkFailure(error: unknown): boolean {
  // The engines word a dropped connection differently: "Failed to fetch"
  // (Chromium), "NetworkError when attempting to fetch resource." (Firefox),
  // "Load failed" (WebKit, so every Safari and iOS browser). Missing the last
  // files an `$exception` whenever a Safari connection blips mid-upload.
  if (error instanceof TypeError && /fetch|network|^load failed/i.test(error.message)) return true
  const name = (error as { name?: unknown } | null)?.name
  return name === 'AbortError' || name === 'NetworkError' || name === 'TimeoutError'
}

/**
 * Set once the page is unloading, which is when the browser cancels its
 * in-flight fetches.
 *
 * `/connect/instagram` sends a signed-out visitor to `/login` by a full
 * navigation, and the subscription fetch it had started is cancelled on the
 * way out: a `subscription_context.load / network` 1.7s after landing, twice
 * for one iOS user on 2026-10-22, for a page nobody was looking at any more.
 * `pagehide` and not `beforeunload`, which iOS Safari never fires and which a
 * leave-page prompt can cancel. `pageshow` clears it for a bfcache return.
 */
let pageLeaving = false
if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    pageLeaving = true
  })
  window.addEventListener('pageshow', () => {
    pageLeaving = false
  })
}

/**
 * Why a fetch could not have worked, when the browser already knows.
 *
 * A network failure is not one outcome. A request that dies while the user is
 * staring at the page is a broken page; the same rejection from a tab that has
 * been backgrounded for an hour, or from a laptop with its lid shut, is the
 * environment doing exactly what it does, and no human saw an error.
 *
 * Both arrive as `TypeError: Failed to fetch`, so a single `network` reason
 * counts them together and the total means nothing. `subscription_context.load`
 * is the case that forced this: it polls on an interval, so a sleeping machine
 * files a "failed to load subscription data" for a user who was not there —
 * two such reports for one user on 2026-08-25, twelve minutes apart, on a page
 * they had already stopped looking at.
 *
 * Returns null when the browser gives no such excuse, which is the case that
 * genuinely deserves attention.
 */
export function unattendedReason(): string | null {
  if (pageLeaving) return 'navigating'
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return 'offline'
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    return 'network_hidden'
  }
  return null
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
  if (isNetworkFailure(error)) {
    // The request never reached us, so there is no line of ours to change: the
    // product-event tier, as `classifyClientFailure` already rules for callers
    // that go through it. Decided here too because most catches call this
    // directly, and each of them would otherwise file a dropped connection as
    // an `$exception`.
    console.warn(`[${scope}]`, error)
    trackEvent(EVENTS.CLIENT_FLOW_FAILED, {
      flow: scope,
      reason: unattendedReason() ?? 'network',
      ...properties,
    })
    return
  }
  console.error(`[${scope}]`, error)
  const fingerprint = firebaseFingerprint(error, scope)
  posthogAnalytics.captureException(error, {
    scope,
    handled: true,
    ...(fingerprint ? { $exception_fingerprint: fingerprint } : {}),
    ...properties,
  })
}

/**
 * A stable grouping key for a Firebase SDK error: `<scope>:<code>`.
 *
 * Firebase errors reach us from minified SDK code with no frames of ours, and
 * PostHog's default grouping then has little but the class name to go on. On
 * 2026-09-25 that filed "Failed to get document because the client is
 * offline" (`auth.state_handler`, code `unavailable`) under the same issue as a
 * 2026-09-02 "Missing or insufficient permissions" from
 * `workspace_account_counts.load` — two unrelated failures, one of them not a
 * defect at all, sharing one issue and one occurrence count.
 *
 * Only Firebase errors, which always carry a `code`: other handled errors keep
 * PostHog's frame-based grouping, which works when there are frames. Never an
 * id or a message in the key (see CLAUDE.md), so occurrences accumulate.
 */
export function firebaseFingerprint(error: unknown, scope: string): string | null {
  if (typeof error !== 'object' || error === null) return null
  if ((error as { name?: unknown }).name !== 'FirebaseError') return null
  const code = (error as { code?: unknown }).code
  if (typeof code !== 'string' || code === '') return null
  return `${scope}:${code}`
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
