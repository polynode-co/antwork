/**
 * A signed-in session without the analytics cookie (EU banner pending or
 * "No thanks") cannot be identified: PostHog captures it as
 * `cookieless_<hash>`. It still has to be findable by user, so identify tags
 * it with `app_user_id` instead, never the email, and never touches consent.
 */
jest.mock('posthog-js', () => ({
  __esModule: true,
  default: {
    get_explicit_consent_status: jest.fn(),
    register: jest.fn(),
    unregister: jest.fn(),
    identify: jest.fn(),
    reset: jest.fn(),
    opt_in_capturing: jest.fn(),
    opt_out_capturing: jest.fn(),
  },
}))
jest.mock('@/lib/posthog-ready', () => ({ whenPostHogReady: (fn: () => void) => fn() }))
jest.mock('@/lib/config', () => ({
  getConfig: () => ({ environment: 'prd', analytics: { posthog: { apiKey: 'k', host: 'h' } } }),
}))

import posthog from 'posthog-js'
import { posthogAnalytics } from '@/lib/analytics'

const mockPosthog = posthog as unknown as Record<string, jest.Mock>

beforeAll(() => {
  ;(globalThis as { window?: unknown }).window = globalThis
})
afterAll(() => {
  delete (globalThis as { window?: unknown }).window
})
beforeEach(() => jest.clearAllMocks())

it('tags a cookieless signed-in session with the uid and does not identify', () => {
  mockPosthog.get_explicit_consent_status.mockReturnValue('pending')
  posthogAnalytics.identify('uid-1', { email: 'someone@example.com' })
  expect(mockPosthog.register).toHaveBeenCalledWith({ app_user_id: 'uid-1' })
  expect(mockPosthog.identify).not.toHaveBeenCalled()
  expect(mockPosthog.opt_in_capturing).not.toHaveBeenCalled()
  expect(JSON.stringify(mockPosthog.register.mock.calls)).not.toContain('@')
})

it('keeps a "No thanks" cookieless too', () => {
  mockPosthog.get_explicit_consent_status.mockReturnValue('denied')
  posthogAnalytics.identify('uid-2', { email: 'someone@example.com' })
  expect(mockPosthog.register).toHaveBeenCalledWith({ app_user_id: 'uid-2' })
  expect(mockPosthog.identify).not.toHaveBeenCalled()
})

it('identifies with the cookie and drops the tag', () => {
  mockPosthog.get_explicit_consent_status.mockReturnValue('granted')
  posthogAnalytics.identify('uid-3', { email: 'someone@example.com' })
  expect(mockPosthog.identify).toHaveBeenCalledWith('uid-3', { email: 'someone@example.com' })
  expect(mockPosthog.unregister).toHaveBeenCalledWith('app_user_id')
})

it('drops the tag on reset', () => {
  posthogAnalytics.reset()
  expect(mockPosthog.unregister).toHaveBeenCalledWith('app_user_id')
  expect(mockPosthog.reset).toHaveBeenCalled()
})

it('keeps the cookie answer across a sign-out', () => {
  // posthog.reset() clears stored consent; without it (#2920) the recorder
  // kept running with no session manager and threw.
  mockPosthog.get_explicit_consent_status.mockReturnValue('granted')
  posthogAnalytics.reset()
  expect(mockPosthog.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false })
  expect(mockPosthog.reset.mock.invocationCallOrder[0]).toBeLessThan(
    mockPosthog.opt_in_capturing.mock.invocationCallOrder[0]
  )

  jest.clearAllMocks()
  mockPosthog.get_explicit_consent_status.mockReturnValue('denied')
  posthogAnalytics.reset()
  expect(mockPosthog.opt_out_capturing).toHaveBeenCalled()
  expect(mockPosthog.opt_in_capturing).not.toHaveBeenCalled()

  jest.clearAllMocks()
  mockPosthog.get_explicit_consent_status.mockReturnValue('pending')
  posthogAnalytics.reset()
  expect(mockPosthog.opt_in_capturing).not.toHaveBeenCalled()
  expect(mockPosthog.opt_out_capturing).not.toHaveBeenCalled()
})

it('identifies a signed-in session once the visitor accepts, and re-tags it on "No thanks"', () => {
  // "Accept" mid-session used to leave a signed-in user on a fresh
  // anonymous id, with no tag and no identify.
  mockPosthog.get_explicit_consent_status.mockReturnValue('pending')
  posthogAnalytics.identify('uid-4', { email: 'someone@example.com' })
  expect(mockPosthog.identify).not.toHaveBeenCalled()

  mockPosthog.get_explicit_consent_status.mockReturnValue('granted')
  posthogAnalytics.reapplyIdentity()
  expect(mockPosthog.identify).toHaveBeenCalledWith('uid-4', { email: 'someone@example.com' })

  jest.clearAllMocks()
  mockPosthog.get_explicit_consent_status.mockReturnValue('denied')
  posthogAnalytics.reapplyIdentity()
  expect(mockPosthog.register).toHaveBeenCalledWith({ app_user_id: 'uid-4' })
  expect(mockPosthog.identify).not.toHaveBeenCalled()
})

it('does nothing on a cookie answer when nobody is signed in', () => {
  posthogAnalytics.reset()
  jest.clearAllMocks()
  mockPosthog.get_explicit_consent_status.mockReturnValue('granted')
  posthogAnalytics.reapplyIdentity()
  expect(mockPosthog.identify).not.toHaveBeenCalled()
  expect(mockPosthog.register).not.toHaveBeenCalled()
})
