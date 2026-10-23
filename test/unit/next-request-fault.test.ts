import { nextBadRequestReason } from '@/lib/next-request-fault'

/**
 * Next throws these deep inside its own runtime for requests it answers itself.
 * They must not reach `$exception`, because no line of our code would change.
 */
describe('nextBadRequestReason', () => {
  it('names the malformed router-state-header error', () => {
    const error = new Error('The router state header was sent but could not be parsed.')

    expect(nextBadRequestReason(error)).toBe('router_state_header_unparseable')
  })

  it('matches when Next wraps the message in extra context', () => {
    const error = new Error(
      'Invariant: The router state header was sent but could not be parsed. This is a bug in Next.js'
    )

    expect(nextBadRequestReason(error)).toBe('router_state_header_unparseable')
  })

  it('names an RSC request that Next could only answer in plain text', () => {
    const error = new Error(
      'Invariant: Expected RSC response, got text/plain. This is a bug in Next.js.'
    )

    expect(nextBadRequestReason(error)).toBe('rsc_request_got_plain_text')
  })

  it('still reports the RSC invariant for any other content type', () => {
    const error = new Error('Invariant: Expected RSC response, got text/html. This is a bug in Next.js.')

    expect(nextBadRequestReason(error)).toBeUndefined()
  })

  it('returns undefined for an ordinary route error, which still reports', () => {
    expect(nextBadRequestReason(new Error('firestore is down'))).toBeUndefined()
  })

  it('returns undefined for a non-Error value', () => {
    expect(nextBadRequestReason('a string rejection')).toBeUndefined()
  })
})
