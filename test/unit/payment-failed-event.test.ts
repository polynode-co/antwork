/**
 * `payment_failed` for a past-due plan renewal names the plan, its status and
 * the grace end on the event itself, which the internal alert
 * (`emails/lifecycle/payment-alert.ts`) shows. The plans path never `$set`s
 * the person here, so a person property alone could not fill it.
 */

const DAY = 86_400_000
const FIRST_ATTEMPT_S = Date.parse('2026-12-10T17:00:00Z') / 1000

let users: Record<string, Record<string, unknown>>
let captured: Array<{ id: string; event: string; props: Record<string, unknown>; options?: unknown }>

jest.mock('@/lib/billing/pro-subscription', () => ({
  PRO_PLAN_FLOW: 'pro_plan',
  isProPlanSubscription: (s: { metadata?: { flow?: string } }) => s.metadata?.flow === 'pro_plan',
  syncProSubscription: async () => {},
}))
jest.mock('firebase-admin/firestore', () => ({
  Timestamp: { fromMillis: (ms: number) => ({ toMillis: () => ms }), now: () => ({ toMillis: () => Date.now() }) },
  FieldValue: { delete: () => '__delete__' },
}))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => ({
      doc: (id: string) => ({
        get: async () => ({ exists: id in users, data: () => users[id] }),
        update: async (fields: Record<string, unknown>) => {
          users[id] = { ...users[id], ...fields }
        },
      }),
    }),
  }),
}))
jest.mock('@/lib/server-analytics', () => ({
  captureServer: async (id: string, event: string, props: Record<string, unknown>, options?: unknown) => {
    captured.push({ id, event, props, options })
  },
  identifyServer: async () => {},
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: async () => {} }))
jest.mock('@/lib/billing/trial-deadline', () => ({
  ...jest.requireActual('@/lib/billing/trial-deadline'),
  userTimeZone: async () => 'Europe/Madrid',
}))

import { processWebhookEvent } from '@/lib/webhook-processing'

const failedInvoice = {
  id: 'in_1',
  hosted_invoice_url: 'https://invoice.stripe.com/i/in_1',
  created: FIRST_ATTEMPT_S,
  status_transitions: { finalized_at: FIRST_ATTEMPT_S },
  parent: { subscription_details: { subscription: 'sub_plan' } },
}

const stripe = (status: string) =>
  ({
    subscriptions: {
      retrieve: async () => ({ id: 'sub_plan', status, metadata: { flow: 'pro_plan', firebase_uid: 'u1' } }),
    },
  }) as never

const event = () =>
  ({ id: 'evt_1', type: 'invoice.payment_failed', created: FIRST_ATTEMPT_S, data: { object: failedInvoice } }) as never

const paymentFailed = () => captured.filter((c) => c.event === 'payment_failed')

beforeEach(() => {
  captured = []
  users = { u1: { proStatus: 'past_due', proPlan: 'scale', proSubscriptionId: 'sub_plan' } }
})

it('carries the plan, its name, the status and the grace end for a past-due plan', async () => {
  await processWebhookEvent(event(), stripe('past_due'))

  const [failed] = paymentFailed()
  expect(failed.props).toMatchObject({
    billing_model: 'plans',
    plan: 'scale',
    plan_id: 'scale',
    plan_name: 'Scale',
    status: 'past_due',
    subscription_status: 'past_due',
    became_past_due: true,
    grace_ends_at: new Date(FIRST_ATTEMPT_S * 1000 + 7 * DAY).toISOString(),
  })
  // Nothing written to the person: the plan fields there belong to `syncProSubscription`.
  expect(failed.options).toBeUndefined()
})

it('names the same plan and grace end as the customer notice sent with it', async () => {
  await processWebhookEvent(event(), stripe('past_due'))

  const notice = captured.find((c) => c.event === 'payment_failed_notice')!
  const [failed] = paymentFailed()
  expect(failed.props.plan_name).toBe(notice.props.plan_name)
  expect(failed.props.grace_ends_at).toBe(notice.props.grace_ends_at)
})

it('counts the grace from the stored stamp on a later retry', async () => {
  const since = FIRST_ATTEMPT_S * 1000 - 2 * DAY
  users.u1.proPastDueSince = { toMillis: () => since }
  users.u1.proPlan = 'builder'

  await processWebhookEvent(event(), stripe('past_due'))

  expect(paymentFailed()[0].props).toMatchObject({
    plan: 'builder',
    plan_id: 'pro',
    plan_name: 'Pro',
    grace_ends_at: new Date(since + 7 * DAY).toISOString(),
  })
})

it('still sends the event, without the detail, when the user document is missing', async () => {
  users = {}
  await processWebhookEvent(event(), stripe('past_due'))

  const [failed] = paymentFailed()
  expect(failed.id).toBe('u1')
  expect(failed.props.plan_name).toBeUndefined()
  expect(failed.props.grace_ends_at).toBeUndefined()
})
