import { LIFECYCLE_EMAILS } from '@/lib/emails/lifecycle'
import { paymentFailed } from '@/lib/emails/lifecycle/payment-failed'
import { paymentFailedLastCall, paymentFailedReminder } from '@/lib/emails/lifecycle/payment-failed-reminders'
import { paymentFailedBack, paymentFailedEnded, paymentFailedPaused } from '@/lib/emails/lifecycle/payment-failed-pause'

/**
 * Emails 2 and 3 of a failed renewal (`payment-failed-reminders.ts`): each in
 * its own workflow on `payment_failed_reminder` at its stage, masked per
 * invoice, from the billing sender, with the first email's one button.
 */
const FOLLOW_UPS = [
  [paymentFailedReminder, 'reminder'],
  [paymentFailedLastCall, 'last_call'],
] as const

describe('the failed-payment follow-ups', () => {
  it.each(FOLLOW_UPS)('%#: registered into its own workflow, triggered on its stage and masked per invoice', (email, stage) => {
    expect(LIFECYCLE_EMAILS).toContain(email)
    expect(email.sender).toBe('billing')
    expect(email.target.kind).toBe('hog_flow_action')
    const [trigger] = email.workflow!.trigger.filters.events
    expect(trigger.id).toBe('payment_failed_reminder')
    expect(trigger.properties).toContainEqual({ key: 'stage', type: 'event', value: [stage], operator: 'exact' })
    expect(email.workflow!.trigger_masking).toMatchObject({ hash: '{event.properties.invoice_id}' })
  })

  it('live in workflows apart from the first email and from each other', () => {
    const ids = [paymentFailed, paymentFailedReminder, paymentFailedLastCall].map((e) => (e.target as { id: string }).id)
    expect(new Set(ids).size).toBe(3)
  })

  it.each(FOLLOW_UPS)('%#: one button, to the unpaid invoice, in both languages', (email) => {
    expect(email.html.match(/href="\{\{ event\.properties\.billing_update_url \}\}"/g)).toHaveLength(2)
    expect(email.html).toContain('Update card and pay')
    expect(email.html).toContain('Actualizar tarjeta y pagar')
    expect(email.subject).toContain("{% if person.properties.locale == 'es' %}")
  })

  it('names the date the plan pauses in the last call', () => {
    expect(paymentFailedLastCall.subject).toContain('{{ event.properties.grace_end_on_en }}')
    expect(paymentFailedLastCall.subject).toContain('{{ event.properties.grace_end_on_es }}')
    expect(paymentFailedLastCall.html).toContain('{{ event.properties.grace_end_at_en }}')
  })

  it('leaves the first email as it was', () => {
    expect(paymentFailed.subject).toContain("Your payment didn't go through: update your card to keep")
    expect(paymentFailed.workflow).toBeUndefined()
  })
})

describe('after the dunning: paused, back, ended', () => {
  const AFTER = [
    [paymentFailedPaused, 'past_due_accounts_paused'],
    [paymentFailedBack, 'payment_recovered'],
    [paymentFailedEnded, 'subscription_ended_unpaid'],
  ] as const

  it.each(AFTER)('%#: registered from the billing sender, each in its own workflow on its event', (email, event) => {
    expect(LIFECYCLE_EMAILS).toContain(email)
    expect(email.sender).toBe('billing')
    expect(email.workflow!.trigger.filters.events[0].id).toBe(event)
    expect(email.workflow!.trigger_masking).not.toBeNull()
  })

  it('sends "you are back" only for a payment after the pause email', () => {
    expect(paymentFailedBack.workflow!.trigger.filters.events[0].properties).toContainEqual({
      key: 'after_pause',
      type: 'event',
      value: ['true'],
      operator: 'exact',
    })
  })

  it.each(AFTER)('%#: one full-width button, in both languages', (email) => {
    expect(email.html.match(/<a href="[^"]+" style="display:block;/g)).toHaveLength(2)
    expect(email.subject).toContain("{% if person.properties.locale == 'es' %}")
  })

  it('paused: the button pays the card', () => {
    expect(paymentFailedPaused.html).toContain('href="{{ event.properties.billing_update_url }}"')
  })

  it('back: says which posts come back and which stay drafts, as restoreTrialHeldPosts does', () => {
    expect(paymentFailedBack.html).toContain('whose time is still ahead are back on the schedule')
    expect(paymentFailedBack.html).toContain('still in your drafts, ready to reschedule')
  })

  it('every workflow id is its own', () => {
    const ids = [paymentFailed, paymentFailedReminder, paymentFailedLastCall, paymentFailedPaused, paymentFailedBack, paymentFailedEnded].map(
      (e) => (e.target as { id: string }).id
    )
    expect(new Set(ids).size).toBe(6)
  })
})
