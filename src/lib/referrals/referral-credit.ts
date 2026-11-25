import type Stripe from 'stripe'
import { FieldValue } from 'firebase-admin/firestore'
import { getAdminDb } from '@/lib/firebase-admin'
import { paidPlanOf } from '@/lib/billing/entitlements'
import { captureServer } from '@/lib/server-analytics'
import { EVENTS } from '@/lib/events'
import { convertAtListParity, planCurrencyOf } from '@/lib/billing/currency'

/**
 * The referral program's payout: account credit (Iker, 2026-11-11, #2618).
 *
 * Each payment a referred customer makes earns the referrer 30% of it, as a
 * credit on the referrer's Stripe customer balance, which Stripe takes off
 * their next invoice by itself. No minimum. It is earned only while the
 * referrer is a paying customer (a credit is useless to anyone else, so the
 * rule enforces itself), and never for a self-referral: the referral link
 * names the referrer's uid (`record-referral.ts` already refuses one's own),
 * and here the two accounts must also not share an email, a Stripe customer
 * or a card.
 *
 * One credit per invoice: `referral_credits/{invoiceId}` is written once, and
 * the balance transaction carries the invoice as its idempotency key, so a
 * retried webhook never credits twice.
 */

export const REFERRAL_SHARE = 0.3

type PaidInvoice = Pick<Stripe.Invoice, 'amount_paid' | 'total_excluding_tax' | 'total' | 'subtotal'>

/** What was paid on an invoice before tax, in its minor units (also the partner program's basis). */
export function paidNetOfTax(invoice: PaidInvoice): number {
  const paid = invoice.amount_paid ?? 0
  if (paid <= 0) return 0
  // The tax in what was paid: `total` minus `total_excluding_tax`, never more than was paid.
  const tax = Math.max(0, (invoice.total ?? 0) - (invoice.total_excluding_tax ?? invoice.total ?? 0))
  return Math.max(0, paid - Math.min(tax, paid))
}

/** What a paid invoice earns the referrer, in the invoice's minor units: 30% of what was paid, before tax. */
export function referralCreditFor(invoice: PaidInvoice): number {
  return Math.floor(paidNetOfTax(invoice) * REFERRAL_SHARE)
}

type Doc = Record<string, unknown>

export type ReferralCreditOutcome =
  | { credited: true; referrerId: string; amount: number; currency: string }
  | { credited: false; reason: 'no_referrer' | 'nothing_paid' | 'already_credited' | 'referrer_not_customer' | 'self_referral' | 'no_customer' }

const email = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '')

/** The fingerprint of a customer's default card, to tell one person under two accounts. */
export async function cardFingerprint(stripe: Stripe, customerId: string): Promise<string | null> {
  const customer = await stripe.customers.retrieve(customerId, { expand: ['invoice_settings.default_payment_method'] })
  if (customer.deleted) return null
  const pm = customer.invoice_settings?.default_payment_method
  return pm && typeof pm === 'object' ? (pm.card?.fingerprint ?? null) : null
}

/** Credit the referrer for one paid invoice of a referred customer. Throws only on a Stripe or Firestore failure. */
export async function creditReferrerForInvoice(stripe: Stripe, invoice: Stripe.Invoice): Promise<ReferralCreditOutcome> {
  const amount = referralCreditFor(invoice)
  if (amount <= 0) return { credited: false, reason: 'nothing_paid' }
  const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id
  if (!customerId || !invoice.id) return { credited: false, reason: 'no_customer' }

  const customer = await stripe.customers.retrieve(customerId)
  if (customer.deleted) return { credited: false, reason: 'no_customer' }
  const referredId = customer.metadata?.firebase_uid || customer.metadata?.user_id
  if (!referredId) return { credited: false, reason: 'no_customer' }

  const db = getAdminDb()
  const referred = (await db.collection('users').doc(referredId).get()).data() as Doc | undefined
  const referrerId = typeof referred?.referredBy === 'string' ? referred.referredBy : null
  if (!referrerId) return { credited: false, reason: 'no_referrer' }

  const creditRef = db.collection('referral_credits').doc(invoice.id)
  if ((await creditRef.get()).exists) return { credited: false, reason: 'already_credited' }

  const referrer = (await db.collection('users').doc(referrerId).get()).data() as Doc | undefined
  const referrerCustomerId = typeof referrer?.stripeCustomerId === 'string' ? referrer.stripeCustomerId : null
  // Earned only while the referrer pays: a paid plan and a Stripe customer to credit.
  if (!referrer || !referrerCustomerId || !paidPlanOf(referrer)) return { credited: false, reason: 'referrer_not_customer' }

  // One person under two accounts earns nothing from themselves.
  const sameEmail = email(referrer.email) !== '' && email(referrer.email) === email(referred?.email ?? customer.email)
  let sameCard = false
  if (!sameEmail && referrerCustomerId !== customerId) {
    const [a, b] = await Promise.all([cardFingerprint(stripe, customerId), cardFingerprint(stripe, referrerCustomerId)])
    sameCard = a !== null && a === b
  }
  if (referrerId === referredId || referrerCustomerId === customerId || sameEmail || sameCard) {
    await creditRef.set({
      referrerId,
      referredUserId: referredId,
      invoiceId: invoice.id,
      amount: 0,
      currency: invoice.currency,
      status: 'self_referral',
      createdAt: FieldValue.serverTimestamp(),
    })
    return { credited: false, reason: 'self_referral' }
  }

  // A credit only ever comes off invoices in its own currency, so it goes in
  // the referrer's (their subscription's, #3411): a euro payment credits a
  // dollar subscriber at our list-price parity, and the other way round.
  const { creditCurrency, credit } = referralCreditIn(amount, invoice.currency, referrer.proCurrency)
  if (credit <= 0) return { credited: false, reason: 'nothing_paid' }

  // A negative balance transaction is a credit; Stripe applies it to the next invoice.
  const transaction = await stripe.customers.createBalanceTransaction(
    referrerCustomerId,
    {
      amount: -credit,
      currency: creditCurrency,
      description: 'Referral credit: 30% of a payment by someone you referred',
      metadata: { kind: 'referral_credit', invoice_id: invoice.id, referred_user_id: referredId },
    },
    { idempotencyKey: `referral-credit-${invoice.id}` }
  )
  await creditRef.set({
    referrerId,
    referredUserId: referredId,
    invoiceId: invoice.id,
    amountPaid: invoice.amount_paid,
    // What went on their balance, in its currency; the invoice's own currency
    // is `paidCurrency` when the two differ.
    amount: credit,
    currency: creditCurrency,
    ...(creditCurrency !== invoice.currency ? { paidCurrency: invoice.currency, earnedInPaidCurrency: amount } : {}),
    balanceTransactionId: transaction.id,
    status: 'credited',
    createdAt: FieldValue.serverTimestamp(),
  })
  await captureServer(referrerId, EVENTS.REFERRAL_CREDITED, {
    referred_user_id: referredId,
    amount_minor: credit,
    currency: creditCurrency,
  })
  return { credited: true, referrerId, amount: credit, currency: creditCurrency }
}

/**
 * The referral credit `amount` (minor units of `paidCurrency`) as it goes on
 * the referrer's balance: in their subscription's currency, converted at the
 * plans' list parity when it differs (`convertAtListParity`). A currency the
 * plans are not priced in stays as it was paid.
 */
export function referralCreditIn(
  amount: number,
  paidCurrency: string,
  referrerCurrency: unknown
): { creditCurrency: string; credit: number } {
  const from = planCurrencyOf(paidCurrency)
  const to = planCurrencyOf(referrerCurrency) ?? 'usd'
  if (!from || from === to) return { creditCurrency: paidCurrency, credit: amount }
  return { creditCurrency: to, credit: convertAtListParity(amount, from, to) }
}

/** The referrer's side, for the billing page: how many signed up through them and what they earned, per currency. */
export async function referralSummary(userId: string): Promise<{ referred: number; earned: Array<{ currency: string; amount: number }> }> {
  const db = getAdminDb()
  const [referred, credits] = await Promise.all([
    db.collection('users').where('referredBy', '==', userId).count().get(),
    // One equality filter, so no composite index: the status is read below.
    db.collection('referral_credits').where('referrerId', '==', userId).get(),
  ])
  const byCurrency = new Map<string, number>()
  for (const doc of credits.docs) {
    const { currency, amount, status } = doc.data() as { currency?: string; amount?: number; status?: string }
    if (status === 'credited' && typeof currency === 'string' && typeof amount === 'number') byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amount)
  }
  return {
    referred: referred.data().count,
    earned: [...byCurrency.entries()].map(([currency, amount]) => ({ currency, amount })),
  }
}
