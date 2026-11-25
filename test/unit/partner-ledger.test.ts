/**
 * The partner ledger (#3401): 30% of each paid invoice of an attributed
 * customer, net of tax, once per invoice; reversed on refund and chargeback
 * (and restored when a dispute is won); pending for 60 days, then payable,
 * then paid once a payout is recorded. Stripe here is a test double: nothing
 * reaches the Stripe API.
 */
import type Stripe from 'stripe'
import { Timestamp } from 'firebase-admin/firestore'
import { PartnerFirestore } from '../utils/partner-firestore'

let db: PartnerFirestore
jest.mock('@/lib/server-analytics', () => ({ captureServer: jest.fn() }))
jest.mock('firebase-admin/firestore', () => ({
  ...jest.requireActual('firebase-admin/firestore'),
  FieldValue: { serverTimestamp: () => 'now', increment: (n: number) => ({ __increment: n }) },
}))
jest.mock('@/lib/firebase-admin', () => ({ getAdminDb: () => db }))

import {
  entryStatus,
  partnerShareOf,
  recordPartnerEarning,
  reversePartnerEarningForDispute,
  reversePartnerEarningForRefund,
  summarizeEntries,
} from '@/lib/partners/ledger'
import { markPartnerPaid, partnerDashboard, payableBalances, payableCsv } from '@/lib/partners/payouts'

const DAY = 86_400_000
const PAID_AT = Date.UTC(2026, 9, 1)
const PARTNER = 'PartnerUid0123456789abcd'
const CUSTOMER = 'CustomerUid0123456789abc'

const cards: Record<string, string | null> = { cus_customer: 'fp_customer', cus_partner: 'fp_partner' }
const customers: Record<string, { email: string; uid?: string }> = {
  cus_customer: { email: 'buyer@example.com', uid: CUSTOMER },
  cus_partner: { email: 'partner@example.com', uid: PARTNER },
}
const stripe = {
  customers: {
    retrieve: jest.fn(async (id: string) => ({
      id,
      deleted: false,
      email: customers[id]?.email,
      metadata: customers[id]?.uid ? { firebase_uid: customers[id].uid } : {},
      invoice_settings: { default_payment_method: cards[id] ? { card: { fingerprint: cards[id] } } : null },
    })),
  },
  invoicePayments: {
    list: jest.fn(async (params: { payment: { payment_intent: string } }) => ({
      data: params.payment.payment_intent === 'pi_1' ? [{ invoice: 'in_1' }] : [],
    })),
  },
} as unknown as Stripe

// $29 paid, of which $4.83 tax: the basis is $24.17, the earning $7.25.
const invoice = (over: Partial<Stripe.Invoice> = {}) =>
  ({
    id: 'in_1',
    customer: 'cus_customer',
    currency: 'usd',
    amount_paid: 2900,
    total: 2900,
    total_excluding_tax: 2417,
    subtotal: 2417,
    status_transitions: { paid_at: PAID_AT / 1000 },
    ...over,
  }) as Stripe.Invoice

const entries = () => db.all('partner_earnings').map(([id, e]) => ({ id, ...e })) as Array<{ id: string; amount: number; kind: string; payoutId: string | null; payableAt: Timestamp; currency: string }>

beforeEach(() => {
  db = new PartnerFirestore()
  db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: true, clicks: 12 })
  db.seed('users', PARTNER, { email: 'partner@example.com', partner: { slug: 'maker-jane' } })
  db.seed('users', CUSTOMER, {
    email: 'buyer@example.com',
    partnerReferral: { slug: 'maker-jane', partnerUid: PARTNER, source: 'link' },
    proSubscriptionId: 'sub_1',
    proStatus: 'active',
    proPlan: 'business',
  })
  cards.cus_customer = 'fp_customer'
})

describe('earning on a payment', () => {
  it('is 30% of what was paid, net of tax', () => {
    expect(partnerShareOf(invoice())).toBe(725)
    expect(partnerShareOf(invoice({ amount_paid: 0 }))).toBe(0)
  })

  it('records one pending earning per invoice, payable 60 days after the payment', async () => {
    expect(await recordPartnerEarning(stripe, invoice(), PAID_AT)).toEqual({ recorded: true, partnerUid: PARTNER, amount: 725, currency: 'usd' })
    expect(await recordPartnerEarning(stripe, invoice(), PAID_AT)).toEqual({ recorded: false, reason: 'already_recorded' })
    const [entry] = entries()
    expect(entry).toMatchObject({ id: 'in_1', kind: 'earning', amount: 725, payoutId: null, slug: 'maker-jane' })
    expect(entry.payableAt.toMillis()).toBe(PAID_AT + 60 * DAY)
  })

  it('earns nothing on a customer with no partner, or for the partner themselves', async () => {
    db.seed('users', CUSTOMER, { email: 'buyer@example.com' })
    expect(await recordPartnerEarning(stripe, invoice())).toEqual({ recorded: false, reason: 'no_partner' })

    // Same person: the same email, or the same card under another account.
    db.seed('users', CUSTOMER, { email: 'partner@example.com', partnerReferral: { slug: 'maker-jane', partnerUid: PARTNER } })
    expect(await recordPartnerEarning(stripe, invoice())).toEqual({ recorded: false, reason: 'self_referral' })
    db.seed('users', CUSTOMER, { email: 'buyer@example.com', partnerReferral: { slug: 'maker-jane', partnerUid: PARTNER } })
    db.seed('users', PARTNER, { email: 'partner@example.com', stripeCustomerId: 'cus_partner', partner: { slug: 'maker-jane' } })
    cards.cus_customer = 'fp_partner'
    expect(await recordPartnerEarning(stripe, invoice())).toEqual({ recorded: false, reason: 'self_referral' })
    expect(entries()).toHaveLength(0)
  })

  it('stops earning once the partner is deactivated', async () => {
    db.seed('partners', 'maker-jane', { slug: 'maker-jane', uid: PARTNER, active: false })
    expect(await recordPartnerEarning(stripe, invoice())).toEqual({ recorded: false, reason: 'partner_inactive' })
  })
})

describe('reversals', () => {
  beforeEach(async () => {
    await recordPartnerEarning(stripe, invoice(), PAID_AT)
  })

  const charge = (amount_refunded: number) => ({ id: 'ch_1', payment_intent: 'pi_1', amount: 2900, amount_refunded }) as Stripe.Charge

  it('takes a partial refund off, then the rest, never twice and never past zero', async () => {
    expect(await reversePartnerEarningForRefund(stripe, charge(1450))).toBe(-363)
    expect(await reversePartnerEarningForRefund(stripe, charge(1450))).toBe(0)
    expect(await reversePartnerEarningForRefund(stripe, charge(2900))).toBe(-362)
    expect(await reversePartnerEarningForRefund(stripe, charge(2900))).toBe(0)
    expect(entries().reduce((s, e) => s + e.amount, 0)).toBe(0)
  })

  it('a refund keeps its earning’s payable date, so a refund inside the hold cancels it out', async () => {
    await reversePartnerEarningForRefund(stripe, charge(2900))
    const refund = entries().find((e) => e.kind === 'refund')!
    expect(refund.payableAt.toMillis()).toBe(PAID_AT + 60 * DAY)
    expect(summarizeEntries(entries(), PAID_AT + 61 * DAY)).toEqual([{ currency: 'usd', earned: 0, pending: 0, payable: 0, paid: 0 }])
  })

  it('reverses a chargeback, and puts it back when the dispute is won', async () => {
    const dispute = (status: string) => ({ id: 'dp_1', payment_intent: 'pi_1', amount: 2900, status }) as Stripe.Dispute
    expect(await reversePartnerEarningForDispute(stripe, dispute('needs_response'), 'created')).toBe(-725)
    expect(await reversePartnerEarningForDispute(stripe, dispute('needs_response'), 'created')).toBe(0)
    expect(await reversePartnerEarningForDispute(stripe, dispute('lost'), 'closed')).toBe(0)
    expect(await reversePartnerEarningForDispute(stripe, dispute('won'), 'closed')).toBe(725)
    expect(await reversePartnerEarningForDispute(stripe, dispute('won'), 'closed')).toBe(0)
    expect(entries().reduce((s, e) => s + e.amount, 0)).toBe(725)
  })

  it('ignores a refund of a payment that earned nothing', async () => {
    expect(await reversePartnerEarningForRefund(stripe, { ...charge(2900), payment_intent: 'pi_other' } as Stripe.Charge)).toBe(0)
  })
})

describe('pending, payable, paid', () => {
  it('is pending for 60 days after the payment, then payable, then paid', () => {
    const payableAt = Timestamp.fromMillis(PAID_AT + 60 * DAY)
    expect(entryStatus({ payableAt, payoutId: null }, PAID_AT + 59 * DAY)).toBe('pending')
    expect(entryStatus({ payableAt, payoutId: null }, PAID_AT + 60 * DAY)).toBe('payable')
    expect(entryStatus({ payableAt, payoutId: 'po_1' }, PAID_AT + 59 * DAY)).toBe('paid')
  })

  it('records a payout of exactly the payable balance and marks what it covered', async () => {
    await recordPartnerEarning(stripe, invoice(), PAID_AT)
    await recordPartnerEarning(stripe, invoice({ id: 'in_2', status_transitions: { paid_at: (PAID_AT + 30 * DAY) / 1000 } } as Partial<Stripe.Invoice>), PAID_AT)
    const now = PAID_AT + 70 * DAY // in_1 is payable, in_2 still pending

    expect(await payableBalances(now)).toEqual([
      { slug: 'maker-jane', partnerUid: PARTNER, email: 'partner@example.com', currency: 'usd', payable: 725, entries: 1 },
    ])
    expect(payableCsv(await payableBalances(now))).toBe(
      'partner_slug,partner_uid,email,currency,payable_minor,payable,entries\n' +
        `maker-jane,${PARTNER},partner@example.com,usd,725,7.25,1\n`
    )

    const base = { slug: 'maker-jane', currency: 'usd', reference: 'transfer 001', paidOn: '2026-12-11', nowMs: now }
    expect(await markPartnerPaid({ ...base, amount: 1450 })).toEqual({ ok: false, reason: 'amount_mismatch', payable: 725 })
    const paid = await markPartnerPaid({ ...base, amount: 725 })
    expect(paid).toMatchObject({ ok: true, amount: 725, entries: 1 })
    expect(await markPartnerPaid({ ...base, amount: 725 })).toEqual({ ok: false, reason: 'nothing_payable' })

    const payoutId = (paid as { payoutId: string }).payoutId
    expect(db.read('partner_payouts', payoutId)).toMatchObject({ partnerUid: PARTNER, amount: 725, reference: 'transfer 001', paidOn: '2026-12-11', entryIds: ['in_1'] })
    expect(db.read('partner_earnings', 'in_1')?.payoutId).toBe(payoutId)
    expect(db.read('partner_earnings', 'in_2')?.payoutId).toBeNull()
    expect(await payableBalances(now)).toEqual([])
  })

  it('a refund after the payout comes off the next one', async () => {
    await recordPartnerEarning(stripe, invoice(), PAID_AT)
    const now = PAID_AT + 70 * DAY
    await markPartnerPaid({ slug: 'maker-jane', currency: 'usd', amount: 725, reference: 'r', paidOn: '2026-12-11', nowMs: now })
    await reversePartnerEarningForRefund(stripe, { id: 'ch_1', payment_intent: 'pi_1', amount: 2900, amount_refunded: 2900 } as Stripe.Charge, now)
    expect(await payableBalances(now)).toEqual([expect.objectContaining({ payable: -725 })])
    expect(await markPartnerPaid({ slug: 'maker-jane', currency: 'usd', amount: 1, reference: 'r', paidOn: '2026-12-12', nowMs: now })).toEqual({
      ok: false,
      reason: 'nothing_payable',
    })
  })

  it('shows the partner counts and totals, never who the customers are', async () => {
    await recordPartnerEarning(stripe, invoice(), PAID_AT)
    db.seed('users', 'SignedUpOnlyUid0123456789', { partnerReferral: { slug: 'maker-jane', partnerUid: PARTNER } })
    const dashboard = await partnerDashboard(PARTNER, PAID_AT + DAY)
    expect(dashboard).toEqual({
      slug: 'maker-jane',
      clicks: 12,
      signups: 2,
      payingCustomers: 1,
      totals: [{ currency: 'usd', earned: 725, pending: 725, payable: 0, paid: 0 }],
    })
    expect(JSON.stringify(dashboard)).not.toContain('buyer@example.com')
    expect(JSON.stringify(dashboard)).not.toContain(CUSTOMER)
    expect(await partnerDashboard(CUSTOMER)).toBeNull()
  })
})

describe('a payment in EUR beside one in USD (#3411)', () => {
  // €29 paid, of which €4.83 VAT: the same basis in euro cents, the earning €7.25.
  const eurInvoice = invoice({ id: 'in_eur', currency: 'eur' })

  it('earns 30% in the currency the customer paid, never converted', async () => {
    expect(await recordPartnerEarning(stripe, eurInvoice, PAID_AT)).toEqual({ recorded: true, partnerUid: PARTNER, amount: 725, currency: 'eur' })
    expect(db.read('partner_earnings', 'in_eur')).toMatchObject({ currency: 'eur', amount: 725, amountPaid: 2900 })
  })

  it('totals, reports and pays out each currency on its own', async () => {
    await recordPartnerEarning(stripe, invoice(), PAID_AT)
    await recordPartnerEarning(stripe, eurInvoice, PAID_AT)
    const now = PAID_AT + 70 * DAY

    expect((await partnerDashboard(PARTNER, now))?.totals).toEqual([
      { currency: 'eur', earned: 725, pending: 0, payable: 725, paid: 0 },
      { currency: 'usd', earned: 725, pending: 0, payable: 725, paid: 0 },
    ])
    expect(payableCsv(await payableBalances(now)).split('\n').slice(1, 3)).toEqual([
      `maker-jane,${PARTNER},partner@example.com,eur,725,7.25,1`,
      `maker-jane,${PARTNER},partner@example.com,usd,725,7.25,1`,
    ])

    // A EUR payout covers the EUR entries only.
    const paid = await markPartnerPaid({ slug: 'maker-jane', currency: 'eur', amount: 725, reference: 'sepa 1', paidOn: '2026-12-11', nowMs: now })
    expect(paid).toMatchObject({ ok: true, amount: 725, entries: 1 })
    expect(db.read('partner_earnings', 'in_1')?.payoutId).toBeNull()
    expect(await payableBalances(now)).toEqual([expect.objectContaining({ currency: 'usd', payable: 725 })])
  })
})

describe('CSV', () => {
  it('never lets a spreadsheet read a field as a formula', () => {
    const csv = payableCsv([{ slug: 'x-y', partnerUid: 'u', email: '=HYPERLINK("bad")', currency: 'usd', payable: -5, entries: 1 }])
    expect(csv.split('\n')[1]).toBe(`x-y,u,"'=HYPERLINK(""bad"")",usd,-5,-0.05,1`)
  })
})
