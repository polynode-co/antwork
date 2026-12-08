import { getPostHogServerClient } from '@/lib/posthog-server-client'
import { log } from '@/lib/log'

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
  // Every server error in the app passes through this one line — the route
  // handlers reach it via `serverErrorResponse` in api-error.ts, and everything
  // Next catches reaches it via `onRequestError`. Emitting it structured makes
  // `scope` a queryable field across the whole app, and it is the record that
  // survives when PostHog is unreachable or unconfigured.
  log.error('server error', {
    scope,
    error: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? error.stack : undefined,
  })

  const posthog = getPostHogServerClient()
  if (!posthog) {
    return
  }

  const err = error instanceof Error ? error : new Error(String(error))
  const { distinctId, ...rest } = properties ?? {}

  // Group on the scope unless the caller decided otherwise.
  //
  // `serverErrorResponse` has always defaulted to `api:<scope>`; this helper
  // defaulted to nothing, so 38 of its 46 call sites — including every
  // entitlement check in `subscription-service.ts` — fell back to PostHog's
  // automatic grouping and the scope survived only as a property. An agent
  // handed the issue got no greppable key.
  //
  // Passing `$exception_fingerprint` explicitly still wins, and passing it as
  // `undefined` is the deliberate way to ask for automatic grouping. That is
  // not hypothetical: `onRequestError` reports every thrown route error under
  // the single scope `route.app`, so defaulting there would merge every
  // unrelated route bug in the app into one issue. Automatic grouping splits
  // them by exception type and frames, which is what that surface needs.
  const wantsAutomaticGrouping =
    properties !== undefined && '$exception_fingerprint' in properties

  try {
    // `captureExceptionImmediate`, not `captureException`. The latter returns
    // void and only queues — on Cloud Run the instance loses CPU as soon as the
    // response is sent, so a queued event is routinely never delivered.
    await posthog.captureExceptionImmediate(err, {
      distinctId,
      properties: {
        scope,
        server: true,
        // The deploy this came from. Undefined outside Cloud Run, which PostHog
        // just omits. The browser half is stamped separately in
        // `posthog-provider.tsx` — an earlier version of this comment claimed the
        // source-map upload already covered it, which was wrong: the upload
        // stamps a release on the SYMBOL SET, not on the event.
        $release: process.env.COMMIT_SHA,
        ...(wantsAutomaticGrouping ? {} : { $exception_fingerprint: scope }),
        ...rest,
      },
    })
  } catch (reportingError) {
    // error-reporting: log-only — a reporting failure must never mask the error
    // being reported.
    console.error('[server-error-reporting] failed to report', reportingError)
  }
}
