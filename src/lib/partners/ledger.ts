import type Stripe from 'stripe'
import { FieldValue, Timestamp } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { cardFingerprint, paidNetOfTax } from '@/lib/referrals/referral-credit'
import { PARTNER_SHARE, payableAtFor } from './partner-code'
import { getActivePartner } from './attribution'

/**
 * The partner earnings ledger (#3401): `partner_earnings/{id}`, append-only.
 *
 * Each paid invoice of an attributed customer adds one `earning` of 30% of what
 * was paid net of tax (`{invoiceId}`). A refund or a chargeback adds a negative
 * entry against it (`refund`, `chargeback`; a won dispute adds a `chargeback_won`
 * that puts it back), never more than the earning left. Cash owed to the
 * partner, never account credit; nothing here moves money.
 *
 * An entry is `pending` until 60 days after the payment, then `payable`, then
 * `paid` once an admin records the payout that covered it (`payouts.ts`). The
 * status is read from `payableAt` and `payoutId`, so no job has to flip it. A
 * reversal takes its earning's `payableAt`: refunded while still pending, the
 * two mature together and cancel; refunded after it was paid out, it is payable
 * at once and comes off the next payout.
 *
 * Idempotent: entry ids come from Stripe (the invoice, the cumulative refunded
 * amount, the dispute), written in a transaction, so a retried webhook adds
 * nothing.
 */

export const PARTNER_EARNINGS = 'partner_earnings'

export type PartnerEntryKind = 'earning' | 'refund' | 'chargeback' | 'chargeback_won'

export interface PartnerEntry {
  partnerUid: string
  slug: string
  kind: PartnerEntryKind
  invoiceId: string
  referredUserId: string
  currency: string
  /** Minor units of `currency`; negative for a reversal. */
  amount: number
  /** The invoice's `amount_paid` (an earning only): the base a refund's share is read against. */
  amountPaid?: number
  paidAt: Timestamp
  payableAt: Timestamp
  payoutId: string | null
}

export type EntryStatus = 'pending' | 'payable' | 'paid'

export function millisOf(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'number') return value
  const maybe = value as { toMillis?: () => number } | null
  return typeof maybe?.toMillis === 'function' ? maybe.toMillis() : 0
}

export function entryStatus(entry: Pick<PartnerEntry, 'payableAt' | 'payoutId'>, nowMs: number): EntryStatus {
  if (entry.payoutId) return 'paid'
  return millisOf(entry.payableAt) <= nowMs ? 'payable' : 'pending'
}

export interface CurrencyTotals {
  currency: string
  /** Everything earned, net of reversals. */
  earned: number
  pending: number
  payable: number
  paid: number
}

/** Per-currency totals of a partner's entries. */
export function summarizeEntries(entries: Array<Pick<PartnerEntry, 'currency' | 'amount' | 'payableAt' | 'payoutId'>>, nowMs: number): CurrencyTotals[] {
  const byCurrency = new Map<string, CurrencyTotals>()
  for (const entry of entries) {
    if (typeof entry.amount !== 'number' || typeof entry.currency !== 'string') continue
    const totals = byCurrency.get(entry.currency) ?? { currency: entry.currency, earned: 0, pending: 0, payable: 0, paid: 0 }
    totals.earned += entry.amount
    totals[entryStatus(entry, nowMs)] += entry.amount
    byCurrency.set(entry.currency, totals)
  }
  return [...byCurrency.values()].sort((a, b) => a.currency.localeCompare(b.currency))
}

/** What a paid invoice earns the partner, in its minor units: 30% of what was paid, before tax. */
export function partnerShareOf(invoice: Parameters<typeof paidNetOfTax>[0]): number {
  return Math.floor(paidNetOfTax(invoice) * PARTNER_SHARE)
}

export type PartnerEarningOutcome =
  | { recorded: true; partnerUid: string; amount: number; currency: string }
  | { recorded: false; reason: 'nothing_paid' | 'no_customer' | 'no_partner' | 'partner_inactive' | 'self_referral' | 'already_recorded' }

const lower = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '')

/** Record the partner's earning on one paid invoice. Throws only on a Stripe or Firestore failure. */
export async function recordPartnerEarning(stripe: Stripe, invoice: Stripe.Invoice, nowMs = Date.now()): Promise<PartnerEarningOutcome> {
  const amount = partnerShareOf(invoice)
  if (amount <= 0) return { recorded: false, reason: 'nothing_paid' }
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
  if (!customerId || !invoice.id) return { recorded: false, reason: 'no_customer' }

  const customer = await stripe.customers.retrieve(customerId)
  if (customer.deleted) return { recorded: false, reason: 'no_customer' }
  const referredId = customer.metadata?.firebase_uid || customer.metadata?.user_id
  if (!referredId) return { recorded: false, reason: 'no_customer' }

  const db = getAdminDb()
  const referred = (await db.collection('users').doc(referredId).get()).data()
  const attribution = referred?.partnerReferral as { slug?: unknown; partnerUid?: unknown } | undefined
  if (typeof attribution?.slug !== 'string' || typeof attribution.partnerUid !== 'string') {
    return { recorded: false, reason: 'no_partner' }
  }
  const partner = await getActivePartner(attribution.slug)
  if (!partner || partner.uid !== attribution.partnerUid) return { recorded: false, reason: 'partner_inactive' }

  // One person under two accounts earns nothing from themselves.
  const partnerUser = (await db.collection('users').doc(partner.uid).get()).data()
  const partnerCustomerId = typeof partnerUser?.stripeCustomerId === 'string' ? partnerUser.stripeCustomerId : null
  const partnerEmail = lower(partnerUser?.email)
  const sameEmail = partnerEmail !== '' && (partnerEmail === lower(referred?.email) || partnerEmail === lower(customer.email))
  let sameCard = false
  if (!sameEmail && partnerCustomerId && partnerCustomerId !== customerId) {
    const [a, b] = await Promise.all([cardFingerprint(stripe, customerId), cardFingerprint(stripe, partnerCustomerId)])
    sameCard = a !== null && a === b
  }
  if (partner.uid === referredId || partnerCustomerId === customerId || sameEmail || sameCard) {
    return { recorded: false, reason: 'self_referral' }
  }

  const paidAtMs = (invoice.status_transitions?.paid_at ?? Math.floor(nowMs / 1000)) * 1000
  const ref = db.collection(PARTNER_EARNINGS).doc(invoice.id)
  const entry: PartnerEntry & { createdAt: FieldValue } = {
    partnerUid: partner.uid,
    slug: partner.slug,
    kind: 'earning',
    invoiceId: invoice.id,
    referredUserId: referredId,
    currency: invoice.currency,
    amount,
    amountPaid: invoice.amount_paid,
    paidAt: Timestamp.fromMillis(paidAtMs),
    payableAt: Timestamp.fromMillis(payableAtFor(paidAtMs)),
    payoutId: null,
    createdAt: FieldValue.serverTimestamp(),
  }
  const created = await db.runTransaction(async (tx) => {
    if ((await tx.get(ref)).exists) return false
    tx.set(ref, entry)
    return true
  })
  if (!created) return { recorded: false, reason: 'already_recorded' }
  return { recorded: true, partnerUid: partner.uid, amount, currency: invoice.currency }
}

/** The invoice a payment intent paid, through Stripe's invoice payments. */
async function invoiceIdForPayment(stripe: Stripe, paymentIntent: string | Stripe.PaymentIntent | null): Promise<string | null> {
  const id = typeof paymentIntent === 'string' ? paymentIntent : paymentIntent?.id
  if (!id) return null
  const payments = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: id }, limit: 1 })
  const invoice = payments.data[0]?.invoice
  return typeof invoice === 'string' ? invoice : (invoice?.id ?? null)
}

type Reversal =
  | { kind: 'refund'; cumulative: number }
  | { kind: 'chargeback'; disputeId: string; disputed: number }
  | { kind: 'chargeback_won'; disputeId: string }

/**
 * Add the reversal entry for one invoice, in a transaction that reads every
 * entry of the invoice first. Returns the amount written (negative for a
 * reversal), or 0 when there was nothing to add.
 */
async function reverse(invoiceId: string, reversal: Reversal, nowMs: number): Promise<number> {
  const db = getAdminDb()
  const earnings = db.collection(PARTNER_EARNINGS)
  return db.runTransaction(async (tx) => {
    const rows = (await tx.get(earnings.where('invoiceId', '==', invoiceId))).docs.map((d) => ({ id: d.id, ...(d.data() as PartnerEntry) }))
    const earning = rows.find((r) => r.kind === 'earning')
    if (!earning || !earning.amountPaid) return 0
    const left = rows.reduce((sum, r) => sum + r.amount, 0)
    const share = (part: number) => Math.round(earning.amount * Math.min(1, Math.max(0, part / earning.amountPaid!)))

    let id: string
    let amount: number
    if (reversal.kind === 'refund') {
      id = `${invoiceId}_refund_${reversal.cumulative}`
      const alreadyReversed = rows.filter((r) => r.kind === 'refund').reduce((sum, r) => sum - r.amount, 0)
      amount = -Math.min(share(reversal.cumulative) - alreadyReversed, left)
    } else if (reversal.kind === 'chargeback') {
      id = `${invoiceId}_chargeback_${reversal.disputeId}`
      amount = -Math.min(share(reversal.disputed), left)
    } else {
      id = `${invoiceId}_chargeback_${reversal.disputeId}_won`
      const lost = rows.find((r) => r.id === `${invoiceId}_chargeback_${reversal.disputeId}`)
      amount = lost ? -lost.amount : 0
    }
    if (rows.some((r) => r.id === id)) return 0
    if (reversal.kind === 'chargeback_won' ? amount <= 0 : amount >= 0) return 0

    const entry: PartnerEntry & { createdAt: FieldValue } = {
      partnerUid: earning.partnerUid,
      slug: earning.slug,
      kind: reversal.kind,
      invoiceId,
      referredUserId: earning.referredUserId,
      currency: earning.currency,
      amount,
      paidAt: Timestamp.fromMillis(nowMs),
      // Matures with its earning: see the note at the top.
      payableAt: earning.payableAt,
      payoutId: null,
      createdAt: FieldValue.serverTimestamp(),
    }
    tx.set(earnings.doc(id), entry)
    return amount
  })
}

/** `charge.refunded`: take the refunded share back off the earning. Throws only on a Stripe or Firestore failure. */
export async function reversePartnerEarningForRefund(stripe: Stripe, charge: Stripe.Charge, nowMs = Date.now()): Promise<number> {
  if (!charge.amount_refunded) return 0
  const invoiceId = await invoiceIdForPayment(stripe, charge.payment_intent)
  if (!invoiceId) return 0
  return reverse(invoiceId, { kind: 'refund', cumulative: charge.amount_refunded }, nowMs)
}

/**
 * `charge.dispute.created` takes the disputed share back; `charge.dispute.closed`
 * as `won` puts it back. Throws only on a Stripe or Firestore failure.
 */
export async function reversePartnerEarningForDispute(
  stripe: Stripe,
  dispute: Stripe.Dispute,
  phase: 'created' | 'closed',
  nowMs = Date.now()
): Promise<number> {
  if (phase === 'closed' && dispute.status !== 'won') return 0
  const invoiceId = await invoiceIdForPayment(stripe, dispute.payment_intent)
  if (!invoiceId) return 0
  return reverse(
    invoiceId,
    phase === 'created'
      ? { kind: 'chargeback', disputeId: dispute.id, disputed: dispute.amount }
      : { kind: 'chargeback_won', disputeId: dispute.id },
    nowMs
  )
}
