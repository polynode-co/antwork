import { onRequestError } from '@/instrumentation'
import { reportServerError } from '@/lib/server-error-reporting'

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn().mockResolvedValue(undefined),
}))

const reported = reportServerError as jest.MockedFunction<typeof reportServerError>

/**
 * `onRequestError` is the widest net in the app — it catches whatever any route
 * handler or server component throws — and it had no test.
 *
 * That mattered more than it looks. With no `$exception` events from
 * `posthog-node`, there is no way to tell whether that means "nothing threw" or
 * "this hook never fires", and the server-side reporters are the surfaces that
 * can otherwise only be tested by shipping to production.
 *
 * These assertions do not prove delivery to PostHog. They prove the half that
 * kept being assumed: that Next's hook is wired to the reporter, with the
 * grouping key and properties the issue is read by.
 */

const request = {
  path: '/api/posts/create',
  method: 'POST',
  headers: {},
} as Parameters<typeof onRequestError>[1]

function context(overrides: Record<string, unknown> = {}) {
  return {
    routerKind: 'App Router',
    routePath: '/api/posts/create',
    routeType: 'route',
    renderSource: undefined,
    revalidateReason: undefined,
    ...overrides,
  } as Parameters<typeof onRequestError>[2]
}

describe('onRequestError', () => {
  beforeEach(() => reported.mockClear())

  it('reports what a route handler throws', async () => {
    const error = new Error('firestore is down')

    await onRequestError(error, request, context())

    expect(reported).toHaveBeenCalledTimes(1)
    expect(reported.mock.calls[0][0]).toBe(error)
  })

  it('groups on the router kind, not on the path', async () => {
    await onRequestError(new Error('boom'), request, context())

    // The path belongs in properties. Folding it into the grouping key would
    // give every dynamic URL its own issue and scatter one defect across
    // hundreds of them.
    expect(reported.mock.calls[0][1]).toBe('route.app')
    expect(reported.mock.calls[0][2]).toMatchObject({
      path: '/api/posts/create',
      method: 'POST',
    })
  })

  it('carries the route template so an issue names the handler to fix', async () => {
    await onRequestError(new Error('boom'), request, context())

    expect(reported.mock.calls[0][2]).toMatchObject({
      routePath: '/api/posts/create',
      routeType: 'route',
    })
  })

  it('reports what a server component throws', async () => {
    await onRequestError(
      new Error('render failed'),
      request,
      context({ routeType: 'render', renderSource: 'react-server-components' })
    )

    expect(reported).toHaveBeenCalledTimes(1)
    expect(reported.mock.calls[0][2]).toMatchObject({
      renderSource: 'react-server-components',
    })
  })

  it('does not filter or sample a genuine error', async () => {
    // Whatever Next hands over gets reported. A non-Error value is coerced by
    // `reportServerError`, not dropped here.
    await onRequestError('a string rejection' as unknown as Error, request, context())

    expect(reported).toHaveBeenCalledTimes(1)
  })
})

describe('client-caused bad requests', () => {
  beforeEach(() => reported.mockClear())

  it('does not file an issue for a malformed router-state header', async () => {
    // Next answered this request itself; no line of our code would change, so it
    // is a log line, not an `$exception` the automated repair loop picks up.
    const error = new Error('The router state header was sent but could not be parsed.')

    await onRequestError(error, request, context())

    expect(reported).not.toHaveBeenCalled()
  })
})

describe('grouping', () => {
  beforeEach(() => reported.mockClear())

  it('asks for automatic grouping rather than grouping on the scope', async () => {
    await onRequestError(new Error('boom'), request, context())

    // `reportServerError` defaults the fingerprint to the scope. Here the scope
    // is `route.app` for EVERY thrown route error in the app, so accepting that
    // default would merge every unrelated route bug into one issue. Passing the
    // key explicitly as undefined is how this surface opts out.
    const properties = reported.mock.calls[0][2] as Record<string, unknown>
    expect('$exception_fingerprint' in properties).toBe(true)
    expect(properties.$exception_fingerprint).toBeUndefined()
  })
})
