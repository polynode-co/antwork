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

    it('names a 200 whose every target was refused targets_refused, not api_200', () => {
      // `/api/posts/create` answers 200 + `success: false` when no target was
      // accepted (posting_too_close, no_targets_accepted…).
      const failure = classifyClientFailure(
        new ApiResponseError('Too close to your last post', 200, undefined, 'posting_too_close'),
      )

      expect(failure).toEqual({ reason: 'targets_refused', report: false })
    })
  })

  describe('the request never got a verdict', () => {
    it('does not report a network failure', () => {
      const failure = classifyClientFailure(new TypeError('Failed to fetch'))

      expect(failure).toEqual({ reason: 'network', report: false })
    })

    it.each(['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed'])(
      'treats "%s" as a dropped connection, in every engine\'s wording',
      (message) => {
        expect(classifyClientFailure(new TypeError(message))).toEqual({ reason: 'network', report: false })
      }
    )

    it('still reports a TypeError that is a bug in our code', () => {
      expect(classifyClientFailure(new TypeError("Cannot read properties of undefined (reading 'load')")).report).toBe(true)
    })

    it('does not report an aborted request', () => {
      const abort = new Error('aborted')
      abort.name = 'AbortError'

      expect(classifyClientFailure(abort).report).toBe(false)
    })

    describe('separating a broken page from an absent user', () => {
      // Both arrive as the same TypeError. Counting them together is what made
      // `subscription_context.load / network` unreadable: an interval poll from
      // a sleeping laptop looks identical to a user staring at a failed page.
      //
      // These run under `jest-environment-node`, so the globals the browser
      // would supply are installed here and removed again. That the suite's
      // other cases still report `network` with neither global present is the
      // server-side path, and it is the correct one — nothing is watching a
      // page there either way.
      const g = globalThis as { document?: unknown; navigator?: unknown }

      afterEach(() => {
        delete g.document
        delete g.navigator
      })

      const browser = (visibilityState: string, onLine: boolean) => {
        g.document = { visibilityState }
        g.navigator = { onLine }
      }

      it('calls a backgrounded tab network_hidden', () => {
        browser('hidden', true)

        expect(classifyClientFailure(new TypeError('Failed to fetch'))).toEqual({
          reason: 'network_hidden',
          report: false,
        })
      })

      it('calls a disconnected machine offline, even in the foreground', () => {
        browser('visible', false)

        expect(classifyClientFailure(new TypeError('Failed to fetch'))).toEqual({
          reason: 'offline',
          report: false,
        })
      })

      it('calls a fetch the unloading page cancelled navigating', () => {
        // The listener installs at module load, so the module is loaded fresh
        // against a window that can fire `pagehide`.
        const g2 = globalThis as { window?: unknown }
        const fakeWindow = new EventTarget()
        g2.window = fakeWindow
        browser('visible', true)
        try {
          jest.isolateModules(() => {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            const fresh = require('@/lib/client-failure') as typeof import('@/lib/client-failure')
            const failed = () => fresh.classifyClientFailure(new TypeError('Load failed'))

            expect(failed().reason).toBe('network')
            fakeWindow.dispatchEvent(new Event('pagehide'))
            expect(failed()).toEqual({ reason: 'navigating', report: false })
            fakeWindow.dispatchEvent(new Event('pageshow'))
            expect(failed().reason).toBe('network')
          })
        } finally {
          delete g2.window
        }
      })

      it('leaves a visible, online failure as plain network', () => {
        browser('visible', true)

        expect(classifyClientFailure(new TypeError('Failed to fetch'))).toEqual({
          reason: 'network',
          report: false,
        })
      })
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

    it.each(['auth/network-request-failed', 'auth/timeout'])(
      'does not report %s — the ID-token refresh never reached the network',
      (code) => {
        // A sleeping laptop raises these on every refresh it misses.
        const failure = classifyClientFailure({ code, message: `Firebase: Error (${code}).` })

        expect(failure.report).toBe(false)
        expect(['network', 'offline', 'network_hidden']).toContain(failure.reason)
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

  /**
   * `/api/socials/<platform>/select` answers 403 for three unrelated refusals.
   * On 2026-08-25 a real signup produced four such answers and the event data could
   * not say which — the reason had to be inferred from `selectedCount`, and the
   * first inference was wrong. `code` is what makes them tell themselves apart.
   */
  it('keeps the machine code so the refusal is queryable', async () => {
    const error = await apiResponseError(
      response(403, {
        error: 'You can only connect 2 more accounts.',
        code: 'social_account_limit_reached',
      }),
      'fallback'
    )

    expect(error.code).toBe('social_account_limit_reached')
    // The message is still the server's prose, untouched — the toast is
    // unchanged and nothing should ever match on it.
    expect(error.message).toBe('You can only connect 2 more accounts.')
  })

  it('leaves the code undefined when the route sends none', async () => {
    const error = await apiResponseError(response(403, { error: 'nope' }), 'fallback')

    expect(error.code).toBeUndefined()
  })

  it('ignores a non-string code rather than trusting the body', async () => {
    const error = await apiResponseError(response(403, { error: 'nope', code: 42 }), 'fallback')

    expect(error.code).toBeUndefined()
  })
})

/**
 * Every 403 the select routes can answer with carries a distinct code, so a
 * plan-limit refusal, a stolen session and a failed limit check are three
 * different rows rather than three identical `api_403`s.
 */
describe('select-route refusal codes', () => {
  const SELECT_ROUTES = ['linkedin', 'facebook', 'youtube']
  const EXPECTED = ['session_owner_mismatch', 'social_account_limit_reached', 'limit_check_failed']

  it.each(SELECT_ROUTES)('%s/select gives every 403 a code', (platform) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { readFileSync } = require('fs')
    const src: string = readFileSync(`src/app/api/socials/${platform}/select/route.ts`, 'utf8')

    const forbidden = src.split('\n').filter((l) => l.includes('status: 403'))
    expect(forbidden).toHaveLength(3)

    for (const code of EXPECTED) {
      expect(src).toContain(`code: '${code}'`)
    }
  })
})
