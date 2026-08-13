import { serverErrorResponse, withRouteErrorReporting } from '@/lib/api-error'
import { reportServerError } from '@/lib/server-error-reporting'

jest.mock('@/lib/server-error-reporting', () => ({
  reportServerError: jest.fn().mockResolvedValue(undefined),
}))

const reported = reportServerError as jest.MockedFunction<typeof reportServerError>

describe('serverErrorResponse', () => {
  beforeEach(() => reported.mockClear())

  it('reports the error and returns the response the caller asked for', async () => {
    const error = new Error('firestore is down')

    const response = await serverErrorResponse(error, 'api.posts.create', {
      body: { error: 'Failed to create post' },
    })

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'Failed to create post' })
    expect(reported).toHaveBeenCalledWith(error, 'api.posts.create', expect.anything())
  })

  it('preserves a non-500 status, because callers key retries off it', async () => {
    // Cloud Tasks retries 5xx and not 4xx, and Stripe schedules its retries the
    // same way. Substituting this helper into a catch must not change that.
    const response = await serverErrorResponse(new Error('nope'), 'api.thing', {
      status: 409,
      body: { error: 'Conflict' },
    })

    expect(response.status).toBe(409)
    expect(reported.mock.calls[0][2]).toMatchObject({ status: 409 })
  })

  it('groups on the scope, not on per-request values', async () => {
    await serverErrorResponse(new Error('a'), 'api.posts.create', {
      workspaceId: 'ws-1',
    })
    await serverErrorResponse(new Error('b'), 'api.posts.create', {
      workspaceId: 'ws-2',
    })

    const prints = reported.mock.calls.map(
      (call) => (call[2] as Record<string, unknown>).$exception_fingerprint
    )
    // Two workspaces, one issue. If the id leaked into the key, Error Tracking
    // would file a new issue per request and none would ever accumulate.
    expect(new Set(prints).size).toBe(1)
    expect(prints[0]).toBe('api:api.posts.create')
  })

  it('passes distinctId through so the exception joins to a person', async () => {
    await serverErrorResponse(new Error('x'), 'api.posts.create', {
      distinctId: 'uid-1',
    })

    expect(reported.mock.calls[0][2]).toMatchObject({ distinctId: 'uid-1' })
  })
})

describe('withRouteErrorReporting', () => {
  beforeEach(() => reported.mockClear())

  it('reports a thrown error and answers 500', async () => {
    const handler = withRouteErrorReporting('api.thing', async () => {
      throw new Error('boom')
    })

    const response = await handler()

    expect(response.status).toBe(500)
    expect(reported).toHaveBeenCalledTimes(1)
  })

  it('is transparent when the handler succeeds', async () => {
    const ok = new Response('fine')
    const handler = withRouteErrorReporting('api.thing', async () => ok)

    expect(await handler()).toBe(ok)
    expect(reported).not.toHaveBeenCalled()
  })
})

describe('reportServerError default grouping', () => {
  beforeEach(() => reported.mockClear())

  it('serverErrorResponse still supplies its own api: key', async () => {
    await serverErrorResponse(new Error('boom'), 'api.posts.create')

    expect(reported.mock.calls[0][2]).toMatchObject({
      $exception_fingerprint: 'api:api.posts.create',
    })
  })
})
