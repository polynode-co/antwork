import { NextResponse } from 'next/server'
import { reportServerError } from '@/lib/server-error-reporting'

/**
 * Error reporting for API routes that handle their own failures.
 *
 * `onRequestError` in `src/instrumentation.ts` reports everything Next *catches*
 * — but Next only catches what a handler throws. The dominant shape in this app
 * is the opposite: catch, `console.error`, return a 500. Next never sees those,
 * so 64 of 68 route files were invisible to Error Tracking, including every
 * internal endpoint the agent service calls and both remaining cron routes.
 *
 * Two exports, and the small one is the primary. `serverErrorResponse` is a
 * one-line substitution inside an existing catch that changes no behaviour;
 * `withRouteErrorReporting` requires deleting the catch and letting the error
 * throw, which changes the response — and for several routes the response *is*
 * the contract (Cloud Tasks retries 5xx and not 4xx, the publish route returns
 * 410 deliberately, Stripe keys its retry schedule off the status). So the
 * wrapper is for new routes and for handlers whose failure response is already
 * uniform, not for retrofitting.
 *
 * `scope` is the grouping key, and the same rules apply as everywhere else:
 * dotted, stable, and never interpolated with an id. `api.posts.create`, not
 * `api.posts.create.abc123` — folding a workspace or post id into the key gives
 * every request its own issue and scatters one defect across hundreds.
 */

type ErrorResponseOptions = {
  /** Defaults to 500. Set it where a caller keys retry behaviour off the code. */
  status?: number
  /** The JSON body to return. Defaults to a generic error. */
  body?: Record<string, unknown>
  /** Firebase UID, when the handler knows whose request failed. */
  distinctId?: string
  /** Overrides the default `api:<scope>` grouping key. */
  fingerprint?: string
} & Record<string, unknown>

/**
 * Report a caught error and build the response to return from the catch.
 *
 * ```ts
 * } catch (error) {
 *   return serverErrorResponse(error, 'api.internal.publish_post', {
 *     body: { error: 'Failed to publish post' },
 *     workspaceId: params.workspaceId,
 *   })
 * }
 * ```
 *
 * Awaited on purpose — `reportServerError` awaits `captureExceptionImmediate`
 * because Cloud Run takes CPU away from an instance the moment its response is
 * written, so a fire-and-forget send is routinely lost.
 */
export async function serverErrorResponse(
  error: unknown,
  scope: string,
  options: ErrorResponseOptions = {}
): Promise<NextResponse> {
  const {
    status = 500,
    body = { error: 'Internal server error' },
    distinctId,
    fingerprint,
    ...properties
  } = options

  await reportServerError(error, scope, {
    distinctId,
    $exception_fingerprint: fingerprint ?? `api:${scope}`,
    status,
    ...properties,
  })

  return NextResponse.json(body, { status })
}

/**
 * Wrap a route handler so anything it throws is reported and turned into a 500.
 *
 * Use for new routes, and for families of handlers with one uniform failure
 * response. Retrofitting an existing handler means deleting its catch, so check
 * what the caller does with the status code first.
 */
export function withRouteErrorReporting<Args extends unknown[]>(
  scope: string,
  handler: (...args: Args) => Promise<Response>
): (...args: Args) => Promise<Response> {
  return async (...args: Args) => {
    try {
      return await handler(...args)
    } catch (error) {
      return serverErrorResponse(error, scope)
    }
  }
}
