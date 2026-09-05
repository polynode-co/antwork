/**
 * The suppression predicate used to match a bare "Cannot read properties of null",
 * which silenced every ordinary null dereference in the app and kept real client bugs
 * out of PostHog. These tests pin the narrow behaviour so it can't regress.
 */
jest.mock('@/lib/analytics', () => ({
  posthogAnalytics: { captureException: jest.fn() },
}))

import { isGoogleOneTapFedCmNoise, isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'
import { posthogAnalytics } from '@/lib/analytics'

const withStack = (message: string, stack: string) => {
  const error = new Error(message)
  error.stack = stack
  return error
}

const NEXT_STACK = 'Error\n    at usePathname (/app/node_modules/next/dist/client/hooks.js:12:5)'
const APP_STACK = 'Error\n    at SelectPage (/app/src/app/[locale]/(app)/page.tsx:44:1)'

describe('isGoogleOneTapFedCmNoise', () => {
  const REJECTION =
    '[GSI_LOGGER]: FedCM get() rejects with NetworkError: Error retrieving a token.'

  it('matches the token-retrieval rejection', () => {
    // Google's own script writes this to console.error when the browser has no
    // Google session to offer. Not a fault, and not ours.
    expect(isGoogleOneTapFedCmNoise(REJECTION)).toBe(true)
    expect(isGoogleOneTapFedCmNoise(new Error(REJECTION))).toBe(true)
  })

  it('leaves the configuration error alone', () => {
    // The one GSI line that IS actionable: it is how you find out an
    // environment's origin was never added to the OAuth client. Silencing it
    // would turn a one-line fix into an afternoon.
    expect(
      isGoogleOneTapFedCmNoise(
        '[GSI_LOGGER]: The given origin is not allowed for the given client ID.'
      )
    ).toBe(false)
  })

  it('does not match on the prefix alone', () => {
    expect(isGoogleOneTapFedCmNoise('[GSI_LOGGER]: something else entirely')).toBe(false)
  })

  it('does not match an unrelated network error', () => {
    expect(isGoogleOneTapFedCmNoise('NetworkError: Error retrieving a token.')).toBe(false)
    expect(isGoogleOneTapFedCmNoise(new Error('FedCM rejects'))).toBe(false)
  })

  it('is safe on nothing', () => {
    expect(isGoogleOneTapFedCmNoise(null)).toBe(false)
    expect(isGoogleOneTapFedCmNoise(undefined)).toBe(false)
  })
})

describe('isNextInternalContextError', () => {
  it('matches the Next.js usePathname-in-error-boundary false positive', () => {
    expect(
      isNextInternalContextError(
        withStack('Cannot read properties of null (reading useContext)', NEXT_STACK)
      )
    ).toBe(true)
  })

  it('does NOT match a plain null dereference', () => {
    expect(
      isNextInternalContextError(
        withStack("Cannot read properties of null (reading 'accounts')", APP_STACK)
      )
    ).toBe(false)
  })

  it('does NOT match an application error that mentions null', () => {
    expect(isNextInternalContextError(new Error('workspace is null'))).toBe(false)
  })

  it('does not match a context error raised from application code', () => {
    expect(isNextInternalContextError(withStack('useContext is broken', APP_STACK))).toBe(false)
  })

  it('falls back to the message when no stack is available', () => {
    expect(isNextInternalContextError('Invalid hook call: useContext of null')).toBe(true)
  })

  it('tolerates null, undefined and non-error values', () => {
    expect(isNextInternalContextError(null)).toBe(false)
    expect(isNextInternalContextError(undefined)).toBe(false)
    expect(isNextInternalContextError({ nope: true })).toBe(false)
  })
})

describe('reportBoundaryError', () => {
  let consoleError: jest.SpyInstance

  beforeEach(() => {
    jest.clearAllMocks()
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  it('reports a real error to PostHog and signals the fallback UI', () => {
    const error = withStack("Cannot read properties of null (reading 'id')", APP_STACK)

    expect(reportBoundaryError(error, 'ErrorBoundary', '\n    at Foo')).toBe(true)
    expect(posthogAnalytics.captureException).toHaveBeenCalledWith(error, {
      boundary: 'ErrorBoundary',
      componentStack: '\n    at Foo',
    })
  })

  it('stays silent for the known Next.js false positive', () => {
    const error = withStack('Cannot read properties of null (reading useContext)', NEXT_STACK)

    expect(reportBoundaryError(error, 'ErrorBoundary')).toBe(false)
    expect(posthogAnalytics.captureException).not.toHaveBeenCalled()
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('omits componentStack when React does not supply one', () => {
    reportBoundaryError(new Error('boom'), 'WorkspaceErrorBoundary', null)

    expect(posthogAnalytics.captureException).toHaveBeenCalledWith(expect.any(Error), {
      boundary: 'WorkspaceErrorBoundary',
    })
  })
})
