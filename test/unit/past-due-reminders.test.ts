/**
 * The two follow-ups to the failed-payment email (`billing/past-due-reminders.ts`):
 * three emails per failed invoice at most, none per Stripe retry, and no
 * follow-up once the invoice is paid or the subscription is cancelled.
 */

const DAY = 86_400_000
const NOW = Date.parse('2026-12-10T09:00:00Z')
const ts = (ms: number) => ({ toMillis: () => ms })

let users: Record<string, Record<string, unknown>>
let events: Array<{ id: string; event: string; props: Record<string, unknown> }>

/** Applies `a.b` paths and the delete sentinel, as Firestore's update does. */
function apply(id: string, fields: Record<string, unknown>) {
  const next = { ...users[id] }
  for (const [path, value] of Object.entries(fields)) {
    const [head, ...rest] = path.split('.')
    if (rest.length === 0) {
      if (value === '__delete__') delete next[head]
      else next[head] = value
    } else {
      next[head] = { ...(next[head] as Record<string, unknown>), [rest.join('.')]: value }
    }
  }
  users[id] = next
}

jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }), now: () => ({ toMillis: () => Date.now() }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ data: () => users[id] }),
        update: async (fields: Record<string, unknown>) => apply(id, fields),
      }),
      // Only the reminders' query: `pastDueEmails.graceEndsAt > now`.
      where: (_field: string, _op: string, value: { toMillis: () => number }) => ({
        get: async () => ({
          docs: Object.entries(users)
            .filter(([, data]) => {
              const end = (data.pastDueEmails as { graceEndsAt?: { toMillis: () => number } } | undefined)?.graceEndsAt
              return end !== undefined && end.toMillis() > value.toMillis()
            })
            .map(([id, data]) => ({
              id,
              data: () => data,
              ref: { update: async (fields: Record<string, unknown>) => apply(id, fields) },
            })),
        }),
      }),
    }),
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>) => {
    events.push({ id, event, props })
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/billing/trial-deadline', () => ({
  ...jest.requireActual('@/lib/billing/trial-deadline'),
  userTimeZone: async () => 'Europe/Madrid',
}))

import { notifyPaymentFailed } from '@/lib/billing/past-due-notices'
import { dueReminder, sweepPastDueReminders } from '@/lib/billing/past-due-reminders'

/** What Stripe answers: the invoice's status and its subscription's. */
let stripeState: { invoice: string; subscription: string; cancelAtPeriodEnd?: boolean }
const stripe = {
  invoices: {
    retrieve: async (id: string) => ({
      id,
      status: stripeState.invoice,
      hosted_invoice_url: `https://invoice.stripe.com/i/${id}`,
      parent: { subscription_details: { subscription: 'sub_1' } },
    }),
  },
  subscriptions: {
    retrieve: async (id: string) => ({
      id,
      status: stripeState.subscription,
      cancel_at_period_end: stripeState.cancelAtPeriodEnd ?? false,
      cancel_at: null,
    }),
  },
} as never

const sweep = (nowMs: number) => sweepPastDueReminders({ nowMs, stripe })
const invoice = (id = 'in_1') => ({ id, hosted_invoice_url: `https://invoice.stripe.com/i/${id}` }) as never
const pastDue = { status: 'past_due' } as never

/** Every customer email for the invoice: the notice, then each follow-up. */
const emails = () =>
  events.filter((e) => e.event === 'payment_failed_notice' || e.event === 'payment_failed_reminder')

beforeEach(() => {
  users = { u1: { proSubscriptionId: 'sub_1', proStatus: 'past_due', proPlan: 'builder', proPastDueSince: ts(NOW) } }
  events = []
  stripeState = { invoice: 'open', subscription: 'past_due' }
})

describe('dueReminder', () => {
  const record = { notifiedAtMs: NOW, graceEndsAtMs: NOW + 7 * DAY, sent: 1 }

  it('sends the reminder from day 3 and the last call the day before the end', () => {
    expect(dueReminder(record, NOW + 2 * DAY)).toBeNull()
    expect(dueReminder(record, NOW + 3 * DAY)).toBe('reminder')
    expect(dueReminder({ ...record, sent: 2 }, NOW + 5 * DAY)).toBeNull()
    expect(dueReminder({ ...record, sent: 2 }, NOW + 6 * DAY)).toBe('last_call')
  })

  it('never a fourth, and nothing once the grace is over', () => {
    expect(dueReminder({ ...record, sent: 3 }, NOW + 6.5 * DAY)).toBeNull()
    expect(dueReminder({ ...record, sent: 2 }, NOW + 7 * DAY)).toBeNull()
  })

  it('skips a missed reminder rather than sending it on the last day', () => {
    expect(dueReminder(record, NOW + 6 * DAY)).toBe('last_call')
  })
})

describe('the failed-payment sequence', () => {
  it('sends three emails per invoice at most, whatever Stripe retries and however often the sweep runs', async () => {
    await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW)
    // Stripe retries the card: every retry fires `invoice.payment_failed`.
    for (const day of [1, 3, 5]) await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW + day * DAY)
    // The hourly sweep across the whole grace and past it.
    for (let hour = 0; hour <= 8 * 24; hour++) await sweep(NOW + hour * 3_600_000)

    const sent = emails()
    expect(sent.map((e) => e.props.stage ?? 'notice')).toEqual(['notice', 'reminder', 'last_call'])
    expect(sent.every((e) => e.props.invoice_id === 'in_1')).toBe(true)
    expect(users.u1.pastDueEmails).toMatchObject({ invoiceId: 'in_1', sent: 3 })
  })

  it('sends the reminder around day 3 and the last call the day before the plan pauses, with that date', async () => {
    await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW)
    await sweep(NOW + 3 * DAY)
    await sweep(NOW + 6 * DAY)
    const [, reminder, lastCall] = emails()
    expect(reminder.props).toMatchObject({ stage: 'reminder', email_number: 2, plan_name: 'Pro' })
    expect(lastCall.props).toMatchObject({
      stage: 'last_call',
      email_number: 3,
      plan_name: 'Pro',
      grace_ends_at: new Date(NOW + 7 * DAY).toISOString(),
      grace_end_on_en: 'December 17',
      grace_end_on_es: '17 de diciembre',
      update_card_url: 'https://invoice.stripe.com/i/in_1',
    })
    expect(String(lastCall.props.billing_update_url)).toBeTruthy()
  })

  it.each([
    ['the invoice was paid', { invoice: 'paid', subscription: 'active' }],
    ['the subscription is active again', { invoice: 'void', subscription: 'active' }],
    ['the subscription was cancelled', { invoice: 'open', subscription: 'canceled' }],
    ['the subscription is set to cancel', { invoice: 'open', subscription: 'past_due', cancelAtPeriodEnd: true }],
  ])('sends no follow-up once %s', async (_case, state) => {
    await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW)
    stripeState = state
    for (let hour = 0; hour <= 8 * 24; hour++) await sweep(NOW + hour * 3_600_000)
    expect(emails()).toHaveLength(1)
    // Stopped for good: nothing left for a later run to ask Stripe about.
    expect(users.u1.pastDueEmails).toBeUndefined()
  })

  it('stops the last call when the payment lands after the reminder', async () => {
    await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW)
    await sweep(NOW + 3 * DAY)
    stripeState = { invoice: 'paid', subscription: 'active' }
    await sweep(NOW + 6 * DAY)
    expect(emails().map((e) => e.props.stage ?? 'notice')).toEqual(['notice', 'reminder'])
  })

  it('starts again for the next invoice that fails', async () => {
    await notifyPaymentFailed('u1', invoice(), pastDue, 'plans', NOW)
    for (const day of [3, 6]) await sweep(NOW + day * DAY)
    users.u1.proPastDueSince = ts(NOW + 31 * DAY)
    await notifyPaymentFailed('u1', invoice('in_2'), pastDue, 'plans', NOW + 31 * DAY)
    for (const day of [34, 37]) await sweep(NOW + day * DAY)
    const sent = emails()
    expect(sent).toHaveLength(6)
    expect(sent.filter((e) => e.props.invoice_id === 'in_2')).toHaveLength(3)
  })
})
