/**
 * The Stripe webhook feeds the partner ledger (#3401): a paid invoice records
 * the earning, a refund or dispute reverses it, and a partner code typed at
 * Checkout attributes the customer and records the invoice Checkout already
 * paid. Stripe is a stub; nothing here calls it.
 */
const calls: string[] = []

jest.mock('@/lib/billing/pro-subscription', () => ({
  PRO_PLAN_FLOW: 'pro_plan',
  isProPlanSubscription: () => false,
  syncProSubscription: async () => undefined,
}))
jest.mock('@/lib/referrals/referral-credit', () => ({
  creditReferrerForInvoice: async () => ({ credited: false, reason: 'no_referrer' }),
}))
jest.mock('@/lib/partners/ledger', () => ({
  recordPartnerEarning: async (_s: unknown, invoice: { id: string }) => {
    calls.push(`earning:${invoice.id}`)
    return { recorded: false, reason: 'no_partner' }
  },
  reversePartnerEarningForRefund: async (_s: unknown, charge: { id: string }) => {
    calls.push(`refund:${charge.id}`)
    return 0
  },
  reversePartnerEarningForDispute: async (_s: unknown, dispute: { id: string }, phase: string) => {
    calls.push(`dispute:${dispute.id}:${phase}`)
    return 0
  },
}))
jest.mock('@/lib/partners/attribution', () => ({
  attributePartnerAtCheckout: async (uid: string, code: string) => {
    calls.push(`code:${uid}:${code}`)
    return code === 'maker-jane' ? { slug: code, uid: 'partner' } : null
  },
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: () => {
      throw new Error('legacy handler reached Firestore')
    },
  }),
}))

import { processWebhookEvent } from '@/lib/webhook-processing'
import { CRITICAL_WEBHOOK_EVENTS } from '@/lib/stripe-config'

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', type, created: 1_700_000_000, data: { object } }) as never

const stripe = {
  invoices: { retrieve: async (id: string) => ({ id, status: 'paid' }) },
} as never

beforeEach(() => {
  calls.length = 0
})

it('reverses the partner earning on a refund and on a dispute opened or closed', async () => {
  await processWebhookEvent(event('charge.refunded', { id: 'ch_1' }), stripe)
  await processWebhookEvent(event('charge.dispute.created', { id: 'dp_1' }), stripe)
  await processWebhookEvent(event('charge.dispute.closed', { id: 'dp_1' }), stripe)
  expect(calls).toEqual(['refund:ch_1', 'dispute:dp_1:created', 'dispute:dp_1:closed'])
  // A lost reversal would overpay a partner: Stripe retries these.
  expect(CRITICAL_WEBHOOK_EVENTS).toEqual(expect.arrayContaining(['charge.refunded', 'charge.dispute.created', 'charge.dispute.closed']))
})

it('reads a partner code from a completed plan Checkout and records the invoice it paid', async () => {
  const session = (value: string | null) => ({
    id: 'cs_1',
    metadata: { flow: 'pro_plan', firebase_uid: 'buyer' },
    invoice: 'in_1',
    custom_fields: [{ key: 'partner_code', text: { value } }],
  })
  await processWebhookEvent(event('checkout.session.completed', session('maker-jane')), stripe)
  expect(calls).toEqual(['code:buyer:maker-jane', 'earning:in_1'])

  calls.length = 0
  await processWebhookEvent(event('checkout.session.completed', session('wrong-code')), stripe)
  expect(calls).toEqual(['code:buyer:wrong-code'])

  calls.length = 0
  await processWebhookEvent(event('checkout.session.completed', session(null)), stripe)
  expect(calls).toEqual([])
})
