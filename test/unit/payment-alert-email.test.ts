import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { paymentAlert } from '@/lib/emails/lifecycle/payment-alert'

/**
 * The internal failed-payment alert reads the plan, status and grace end that
 * `payment_failed` carries (`payment-failed-event.test.ts`), and says nothing
 * about when Stripe cancels that this code does not decide.
 */
describe('the internal payment alert', () => {
  it('is synced to the step that sends it', () => {
    expect(LIFECYCLE_EMAILS).toContain(paymentAlert)
    expect(paymentAlert.target).toEqual({
      kind: 'hog_flow_action',
      id: '01a25f31-2ea3-0000-81e2-0479cf42c4c4',
      actionId: 'email_iker',
    })
  })

  it.each([
    ['html', paymentAlert.html],
    ['text', paymentAlert.text],
  ])('shows the plan name, the status and the grace end from the event (%s)', (_part, body) => {
    expect(body).toContain('event.properties.plan_name')
    expect(body).toContain('event.properties.status')
    expect(body).toContain('event.properties.grace_ends_at')
    // The person stays only as the fallback, after the event.
    expect(body.indexOf('event.properties.plan_name')).toBeLessThan(body.indexOf('person.properties.plan'))
  })

  it('names the plan in the subject from the event', () => {
    expect(paymentAlert.subject).toContain('event.properties.plan_name')
  })

  it.each([
    ['html', paymentAlert.html],
    ['text', paymentAlert.text],
  ])('states no fixed cancellation day count (%s)', (_part, body) => {
    expect(body).not.toMatch(/after \d+ days/)
    expect(body).toContain("Free's limits")
  })
})
