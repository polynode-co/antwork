/**
 * Stripe gives up on a webhook after 10 s. Its handler does not wait for the
 * tax agency's answer to a TicketBAI invoice, and every event leaves its type
 * and duration in the log, whichever handler took it.
 */
const mockSyncInvoice = jest.fn()
const mockSyncCharge = jest.fn()

jest.mock('@/lib/billing/invoicing/ticketbai-invoicing', () => ({
  syncStripeInvoice: (...args: unknown[]) => mockSyncInvoice(...args),
  syncChargeInvoices: (...args: unknown[]) => mockSyncCharge(...args),
  VerifactiError: jest.requireActual('@/lib/billing/invoicing/verifacti').VerifactiError,
}))
jest.mock('@/lib/billing/pro-subscription', () => ({
  PRO_PLAN_FLOW: 'pro_plan',
  isProPlanSubscription: () => true,
  syncProSubscription: async () => undefined,
}))
jest.mock('@/lib/referrals/referral-credit', () => ({ creditReferrerForInvoice: async () => ({ credited: false }) }))
jest.mock('@/lib/partners/ledger', () => ({
  recordPartnerEarning: async () => ({ recorded: false }),
  reversePartnerEarningForRefund: async () => 0,
  reversePartnerEarningForDispute: async () => 0,
}))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn() }))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => ({}) }))
jest.mock('@/lib/log', () => ({ log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }))

import { VerifactiError } from '@/lib/billing/invoicing/verifacti'
import { log } from '@/lib/log'
import { processWebhookEvent } from '@/lib/webhook-processing'

const event = (type: string, object: Record<string, unknown>) =>
  ({ id: 'evt_1', type, created: 1_700_000_000, data: { object } }) as never
const stripe = {} as never
const logged = (level: 'info' | 'warn', name: string) =>
  jest.mocked(log[level]).mock.calls.map((c) => c[1]).find((f) => f?.event === name)

beforeEach(() => {
  jest.clearAllMocks()
  mockSyncInvoice.mockResolvedValue({ outcome: 'waiting', sent: 1 })
  mockSyncCharge.mockResolvedValue({ outcome: 'waiting', sent: 1 })
})

it('sends the TicketBAI invoice of a payment or refund without waiting for the answer', async () => {
  await processWebhookEvent(event('invoice.payment_succeeded', { id: 'in_1' }), stripe)
  expect(mockSyncInvoice).toHaveBeenCalledWith(stripe, { id: 'in_1' }, { awaitAnswer: false })
  await processWebhookEvent(event('charge.refunded', { id: 'ch_1' }), stripe)
  expect(mockSyncCharge).toHaveBeenCalledWith(stripe, 'ch_1', { awaitAnswer: false })
})

it('logs the type and duration of an event, one handled by the plan handler included', async () => {
  await processWebhookEvent(event('customer.subscription.created', { id: 'sub_1' }), stripe)
  expect(logged('info', 'stripe_webhook_processed')).toEqual({
    scope: 'stripe.webhook',
    event: 'stripe_webhook_processed',
    eventType: 'customer.subscription.created',
    eventId: 'evt_1',
    durationMs: expect.any(Number),
  })
})

it('logs the duration of a failed event and still throws, so Stripe retries it', async () => {
  mockSyncInvoice.mockRejectedValue(new VerifactiError(503, 'down'))
  await expect(processWebhookEvent(event('invoice.payment_succeeded', { id: 'in_1' }), stripe)).rejects.toThrow('down')
  expect(logged('warn', 'stripe_webhook_failed')).toMatchObject({ eventType: 'invoice.payment_succeeded', durationMs: expect.any(Number) })
  expect(logged('info', 'stripe_webhook_processed')).toBeUndefined()
})
