import { getPostHogServerClient } from '@/lib/posthog-server-client'

/**
 * Server-side error reporting into the same PostHog project as the browser.
 *
 * The client half of this lives in `error-reporting.ts`. Both write `$exception`
 * events and both take a dotted `scope`, so an issue can be read the same way
 * whichever side raised it.
 *
 * Why this exists separately: Next replaces a server-thrown error's message with
 * an opaque `digest` before it reaches the browser, so the client boundary only
 * ever sees "an error occurred" plus a hash. The real message and stack are only
 * available here.
 *
 * Most code should NOT call this. `onRequestError` in `src/instrumentation.ts`
 * reports everything Next catches, which covers every route handler and server
 * component that lets an error propagate.
 *
 * Call it directly only where a handler swallows its own error and returns a
 * response — Next never sees those, so the hook never fires. The Stripe webhook
 * and the two cron routes are exactly that shape: they return a response on
 * every path by design, because Stripe's retry behaviour and the cron contract
 * both key off the status code.
 */

/**
 * Report a server-side error.
 *
 * `scope` is the grouping key — keep it stable and dotted (`api.stripe_webhook`),
 * and never interpolate ids or messages into it, exactly as on the client.
 *
 * Awaiting matters. Cloud Run stops giving an instance CPU once the response is
 * sent, so an un-awaited send is routinely lost.
 *
 * Pass `distinctId` (the Firebase UID) whenever the caller knows whose request
 * failed. Without it PostHog files the exception against no person at all, so
 * it cannot be joined to the user, the session, or the replay that produced it
 * — which was true of every server-side exception until now.
 */
export async function reportServerError(
  error: unknown,
  scope: string,
  properties?: Record<string, unknown> & { distinctId?: string }
): Promise<void> {
  console.error(`[${scope}]`, error)

  const posthog = getPostHogServerClient()
  if (!posthog) {
    return
  }

  const err = error instanceof Error ? error : new Error(String(error))
  const { distinctId, ...rest } = properties ?? {}

  try {
    // `captureExceptionImmediate`, not `captureException`. The latter returns
    // void and only queues — on Cloud Run the instance loses CPU as soon as the
    // response is sent, so a queued event is routinely never delivered.
    await posthog.captureExceptionImmediate(err, distinctId, {
      scope,
      server: true,
      // The deploy this came from. Browser exceptions already carry a release
      // (the source-map upload stamps `COMMIT_SHA` at build time), but the
      // server half had none, so an issue could not be tied to the commit that
      // introduced it. Undefined outside Cloud Run, which PostHog just omits.
      $release: process.env.COMMIT_SHA,
      ...rest,
    })
  } catch (reportingError) {
    // error-reporting: log-only — a reporting failure must never mask the error
    // being reported
    // Never let reporting failure mask the error being reported.
    console.error('[server-error-reporting] failed to report', reportingError)
  }
}
