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
 */
export async function reportServerError(
  error: unknown,
  scope: string,
  properties?: Record<string, unknown>
): Promise<void> {
  console.error(`[${scope}]`, error)

  const posthog = getClient()
  if (!posthog) {
    return
  }

  const err = error instanceof Error ? error : new Error(String(error))

  try {
    // `captureExceptionImmediate`, not `captureException`. The latter returns
    // void and only queues — on Cloud Run the instance loses CPU as soon as the
    // response is sent, so a queued event is routinely never delivered.
    await posthog.captureExceptionImmediate(err, undefined, {
      scope,
      server: true,
      ...properties,
    })
  } catch (reportingError) {
    // Never let reporting failure mask the error being reported.
    console.error('[server-error-reporting] failed to report', reportingError)
  }
}

/**
 * Wrap a route handler so anything it throws is reported before Next turns it
 * into an opaque 500.
 *
 * Next catches route handler errors itself, so they never reach the process-level
 * handlers in `instrumentation.ts` — a handler that throws is invisible unless it
 * is wrapped here or has its own try/catch. Rethrows, so response behaviour is
 * unchanged.
 *
 * @example
 *   export const POST = withErrorReporting('api.stripe_webhook', async (req) => { ... })
 */
export function withErrorReporting<TArgs extends unknown[], TResult>(
  scope: string,
  handler: (...args: TArgs) => Promise<TResult>
): (...args: TArgs) => Promise<TResult> {
  return async (...args: TArgs): Promise<TResult> => {
    try {
      return await handler(...args)
    } catch (error) {
      await reportServerError(error, scope)
      throw error
    }
  }
}
