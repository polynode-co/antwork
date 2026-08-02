import { PostHog } from 'posthog-node'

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

let client: PostHog | null = null

/**
 * Lazily constructed so importing this module in a build or a test never opens a
 * connection. Returns null when no key is configured — which is every
 * environment except prd, by design (see terraform/app/run.tf).
 */
function getClient(): PostHog | null {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (!key) {
    return null
  }

  if (!client) {
    client = new PostHog(key, {
      host: process.env.NEXT_PUBLIC_POSTHOG_HOST || 'https://eu.i.posthog.com',
      // Cloud Run can freeze or reclaim an instance the moment a response is
      // sent, so a queue waiting for a batch to fill loses whatever is still in
      // it. The volume here is exceptions, not analytics — send each one on its
      // own rather than optimising for throughput we do not have.
      flushAt: 1,
      flushInterval: 0,
    })
  }

  return client
}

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

  const posthog = getClient()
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
      ...rest,
    })
  } catch (reportingError) {
    // Never let reporting failure mask the error being reported.
    console.error('[server-error-reporting] failed to report', reportingError)
  }
}
