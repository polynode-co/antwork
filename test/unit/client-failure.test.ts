import {
  ApiResponseError,
  apiResponseError,
  classifyClientFailure,
} from '@/lib/client-failure'

/**
 * The browser must not re-report what our own server already answered.
 *
 * These cases are the ones that were actually filing `$exception`s they should
 * not have: a plan-limit 429 the create route explicitly declines to report, a
 * validation 400, and "Please reconnect: <account>" — an expired token, which
 * CLAUDE.md names as a product event by example.
 */

describe('classifyClientFailure', () => {
  describe('our own API answered', () => {
    it.each([
      ['plan limit', 429, 'Monthly post limit reached'],
      ['validation', 400, 'Text exceeds the character limit for X'],
      ['expired token', 400, 'Please reconnect: Acme (LinkedIn)'],
      ['not found', 404, 'Post not found'],
      ['forbidden', 403, 'Social account limit reached'],
    ])('does not report a %s refusal', (_label, status, message) => {
      const failure = classifyClientFailure(new ApiResponseError(message, status, message))

      expect(failure.report).toBe(false)
      expect(failure.reason).toBe(`api_${status}`)
    })

    it('does not report a 500 either — the server already filed it', () => {
      // `serverErrorResponse` reports every 500 it returns. Reporting again from
      // the browser splits one defect across two issues.
      const failure = classifyClientFailure(new ApiResponseError('Internal', 500))

      expect(failure.report).toBe(false)
    })
  })

  describe('the request never got a verdict', () => {
    it('does not report a network failure', () => {
      const failure = classifyClientFailure(new TypeError('Failed to fetch'))

      expect(failure).toEqual({ reason: 'network', report: false })
    })

    it('does not report an aborted request', () => {
      const abort = new Error('aborted')
      abort.name = 'AbortError'

      expect(classifyClientFailure(abort).report).toBe(false)
    })
  })

  describe('Firebase', () => {
    it('reports permission-denied — that is our rules', () => {
      // The shape of a sign-up failure that nothing else would surface.
      const failure = classifyClientFailure({ code: 'permission-denied' })

      expect(failure).toEqual({ reason: 'permission-denied', report: true })
    })

    it('reports a namespaced code the same way', () => {
      expect(classifyClientFailure({ code: 'firestore/permission-denied' })).toEqual({
        reason: 'permission-denied',
        report: true,
      })
    })

    it.each(['unavailable', 'deadline-exceeded', 'cancelled', 'resource-exhausted'])(
      'does not report %s — the backend was briefly away',
      (code) => {
        expect(classifyClientFailure({ code }).report).toBe(false)
      }
    )
  })

  it('reports an unexplained throw from our own client code', () => {
    expect(classifyClientFailure(new Error('Cannot read properties of null'))).toEqual({
      reason: 'unknown',
      report: true,
    })
  })
})

describe('apiResponseError', () => {
  const response = (status: number, body: unknown): Response =>
    ({ status, json: async () => body }) as unknown as Response

  it('keeps the server message so the toast is unchanged', async () => {
    const error = await apiResponseError(response(429, { error: 'Monthly limit' }), 'fallback')

    expect(error.message).toBe('Monthly limit')
    expect(error.serverMessage).toBe('Monthly limit')
    expect(error.status).toBe(429)
  })

  it('falls back when the body is not JSON', async () => {
    const broken = {
      status: 502,
      json: async () => {
        throw new Error('not json')
      },
    } as unknown as Response

    const error = await apiResponseError(broken, 'Could not publish')

    expect(error.message).toBe('Could not publish')
    expect(error.status).toBe(502)
  })

  it('is classified as answered-by-our-server', async () => {
    const error = await apiResponseError(response(400, { error: 'bad' }), 'fallback')

    expect(classifyClientFailure(error).report).toBe(false)
  })
})
