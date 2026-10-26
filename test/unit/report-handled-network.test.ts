const captureException = jest.fn()
const trackEvent = jest.fn()

jest.mock('@/lib/analytics', () => ({
  posthogAnalytics: { captureException: (...a: unknown[]) => captureException(...a) },
  trackEvent: (...a: unknown[]) => trackEvent(...a),
}))

import { reportHandledError } from '@/lib/error-reporting'
import { EVENTS } from '@/lib/events'

/**
 * A dropped connection caught by a plain `reportHandledError` is an outcome, not
 * a defect. On 2026-10-21 one iPhone filed 34 "Load failed" `$exception`s from
 * the compose page's post fetch in one second.
 */
describe('reportHandledError and network failures', () => {
  beforeEach(() => {
    captureException.mockClear()
    trackEvent.mockClear()
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  it.each(['Failed to fetch', 'Load failed', 'NetworkError when attempting to fetch resource.'])(
    'counts "%s" as client_flow_failed instead of an $exception',
    (message) => {
      reportHandledError(new TypeError(message), 'compose_page.fetch_post', { postId: 'p1' })

      expect(captureException).not.toHaveBeenCalled()
      expect(trackEvent).toHaveBeenCalledWith(
        EVENTS.CLIENT_FLOW_FAILED,
        expect.objectContaining({ flow: 'compose_page.fetch_post', postId: 'p1' })
      )
    }
  )

  it('still files a TypeError from our own code', () => {
    reportHandledError(new TypeError("Cannot read properties of undefined (reading 'id')"), 'compose_page.fetch_post')

    expect(captureException).toHaveBeenCalledTimes(1)
    expect(trackEvent).not.toHaveBeenCalled()
  })
})
