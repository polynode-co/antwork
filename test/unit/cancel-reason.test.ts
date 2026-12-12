import { CANCEL_FEEDBACK_MAX, readCancelAnswer, stripeCancellationDetails } from '@/lib/billing/cancel-reason'

describe('readCancelAnswer', () => {
  it('keeps a known reason and the trimmed text', () => {
    expect(readCancelAnswer({ reason: 'renew_later', feedback: '  fine for now \n' })).toEqual({
      reason: 'renew_later',
      feedback: 'fine for now',
    })
  })

  it('reads nothing from a missing body, an unknown reason or blank text', () => {
    expect(readCancelAnswer(null)).toEqual({ reason: null, feedback: null })
    expect(readCancelAnswer({ reason: 'bored', feedback: '   ' })).toEqual({ reason: null, feedback: null })
    expect(readCancelAnswer({ reason: 3, feedback: 42 })).toEqual({ reason: null, feedback: null })
  })

  it(`cuts the text at ${CANCEL_FEEDBACK_MAX} characters`, () => {
    const { feedback } = readCancelAnswer({ feedback: 'a'.repeat(CANCEL_FEEDBACK_MAX + 50) })
    expect(feedback).toHaveLength(CANCEL_FEEDBACK_MAX)
  })
})

describe('stripeCancellationDetails', () => {
  it("maps each reason to Stripe's feedback", () => {
    const feedbackOf = (reason: Parameters<typeof stripeCancellationDetails>[0]['reason']) =>
      stripeCancellationDetails({ reason, feedback: null })?.feedback
    expect(feedbackOf('too_expensive')).toBe('too_expensive')
    expect(feedbackOf('missing_feature')).toBe('missing_features')
    expect(feedbackOf('did_not_work')).toBe('low_quality')
    expect(feedbackOf('temporary')).toBe('unused')
    expect(feedbackOf('renew_later')).toBe('other')
    expect(feedbackOf('other')).toBe('other')
  })

  it('sends the text alone as a comment, and nothing when nothing was answered', () => {
    expect(stripeCancellationDetails({ reason: null, feedback: 'hi' })).toEqual({ comment: 'hi' })
    expect(stripeCancellationDetails({ reason: null, feedback: null })).toBeNull()
  })
})
