/**
 * Referral credit (#2618, decided 2026-11-11): 30% of each paid invoice of a
 * referred customer, before tax, onto the referrer's Stripe balance, once per
 * invoice, only while the referrer pays, never for a self-referral.
 */
const users: Record<string, Record<string, unknown>> = {}
const credits: Record<string, Record<string, unknown>> = {}
const capture = jest.fn()
jest.mock('@/lib/server-analytics', () => ({ captureServer: (...a: unknown[]) => capture(...a) }))
jest.mock('firebase-admin/firestore', () => ({ FieldValue: { serverTimestamp: () => 'now' } }))
jest.mock('@/lib/firebase-admin', () => ({
  getAdminDb: () => ({
    collection: (name: string) => {
      const store = name === 'users' ? users : credits
      return {
        doc: (id: string) => ({
          get: async () => ({ exists: id in store, data: () => store[id] }),
          set: async (data: Record<string, unknown>) => {
            store[id] = data
          },
        }),
        where: (field: string, _op: string, value: unknown) => {
          const rows = () => Object.values(store).filter((r) => r[field] === value)
          return {
            get: async () => ({ docs: rows().map((r) => ({ data: () => r })) }),
            count: () => ({ get: async () => ({ data: () => ({ count: rows().length }) }) }),
          }
        },
      }
    },
  }),
}))

import type Stripe from 'stripe'
import { creditReferrerForInvoice, referralCreditFor, referralSummary } from '@/lib/referrals/referral-credit'

const REFERRER = 'RefererUid0123456789abcd'
const REFERRED = 'ReferredUid0123456789abc'
const paying = { proSubscriptionId: 'sub_1', proStatus: 'active', stripeCustomerId: 'cus_referrer', email: 'ana@shop.com' }

const balance = jest.fn(async () => ({ id: 'cbtxn_1' }))
const cards: Record<string, string | null> = { cus_referred: 'fp_a', cus_referrer: 'fp_b' }
const stripe = {
  customers: {
    retrieve: jest.fn(async (id: string) => ({
      id,
      deleted: false,
      email: 'bo@other.com',
      metadata: id === 'cus_referred' ? { firebase_uid: REFERRED } : {},
      invoice_settings: { default_payment_method: cards[id] ? { card: { fingerprint: cards[id] } } : null },
    })),
    createBalanceTransaction: balance,
  },
} as unknown as Stripe

const invoice = (over: Partial<Stripe.Invoice> = {}) =>
  ({ id: 'in_1', customer: 'cus_referred', currency: 'usd', amount_paid: 2299, total: 2299, total_excluding_tax: 1900, subtotal: 1900, ...over }) as Stripe.Invoice

beforeEach(() => {
  for (const s of [users, credits]) for (const k of Object.keys(s)) delete s[k]
  users[REFERRER] = { ...paying }
  users[REFERRED] = { referredBy: REFERRER, email: 'bo@other.com' }
  cards.cus_referred = 'fp_a'
  cards.cus_referrer = 'fp_b'
  balance.mockClear()
  capture.mockReset()
})

it('is 30% of what was paid, before tax', () => {
  expect(referralCreditFor(invoice())).toBe(570)
  expect(referralCreditFor(invoice({ amount_paid: 0 }))).toBe(0)
  // Paid partly from the customer's own balance: only the paid part counts.
  expect(referralCreditFor(invoice({ amount_paid: 1000, total: 1000, total_excluding_tax: 1000 }))).toBe(300)
})

it('credits the referrer once per invoice, with the invoice as idempotency key', async () => {
  expect(await creditReferrerForInvoice(stripe, invoice())).toEqual({ credited: true, referrerId: REFERRER, amount: 570, currency: 'usd' })
  expect(balance).toHaveBeenCalledWith(
    'cus_referrer',
    expect.objectContaining({ amount: -570, currency: 'usd' }),
    { idempotencyKey: 'referral-credit-in_1' }
  )
  expect(capture).toHaveBeenCalledWith(REFERRER, 'referral_credited', expect.objectContaining({ amount_minor: 570 }))
  expect(await creditReferrerForInvoice(stripe, invoice())).toEqual({ credited: false, reason: 'already_credited' })
  expect(balance).toHaveBeenCalledTimes(1)
})

it('earns nothing while the referrer is not paying', async () => {
  users[REFERRER] = { stripeCustomerId: 'cus_referrer' }
  expect(await creditReferrerForInvoice(stripe, invoice())).toEqual({ credited: false, reason: 'referrer_not_customer' })
  expect(balance).not.toHaveBeenCalled()
})

it('earns nothing for an account nobody referred', async () => {
  delete users[REFERRED].referredBy
  expect(await creditReferrerForInvoice(stripe, invoice())).toEqual({ credited: false, reason: 'no_referrer' })
})

it.each([
  ['the same email', () => (users[REFERRED].email = 'ANA@shop.com ')],
  ['the same card', () => (cards.cus_referrer = 'fp_a')],
  ['the same Stripe customer', () => (users[REFERRER].stripeCustomerId = 'cus_referred')],
])('refuses a self-referral by %s, and records it', async (_n, arrange) => {
  arrange()
  expect(await creditReferrerForInvoice(stripe, invoice())).toEqual({ credited: false, reason: 'self_referral' })
  expect(balance).not.toHaveBeenCalled()
  expect(credits.in_1).toMatchObject({ status: 'self_referral', amount: 0 })
})

it('sums what a referrer earned, credited invoices only', async () => {
  await creditReferrerForInvoice(stripe, invoice())
  await creditReferrerForInvoice(stripe, invoice({ id: 'in_2', amount_paid: 1900, total: 1900, total_excluding_tax: 1900 }))
  credits.in_3 = { referrerId: REFERRER, status: 'self_referral', amount: 0, currency: 'usd' }
  expect(await referralSummary(REFERRER)).toEqual({ referred: 1, earned: [{ currency: 'usd', amount: 1140 }] })
})
