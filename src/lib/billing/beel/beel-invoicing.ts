import type Stripe from 'stripe';
import { BeeL, BeeLApiError } from '@beel_es/sdk';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { eurRateForCharge, type EcbRates, type EurRate } from './exchange-rate';
import {
  planCorrective,
  planInvoice,
  type BeelInvoiceBody,
  type ChargeFacts,
  type ChargeLineFact,
  type IssuedLine,
  type NeedsAttentionReason,
  type RefundFact,
} from './invoice-payload';

/**
 * Every paid Stripe charge gets its invoice from the BeeL. API, in euros, and
 * every refund of it a corrective. BeeL.'s own Stripe integration only
 * invoices charges made in EUR, and Checkout charges in USD or the buyer's own
 * currency, so the app issues them itself.
 *
 * `syncChargeInvoices(chargeId)` is the one entry point, from
 * `invoice.payment_succeeded`, `charge.refunded` and the admin retry
 * (`/api/admin/beel-invoices`). It is idempotent:
 *
 * - The record `beel_invoices/{chargeId}` keeps the BeeL. invoice id, the rate
 *   and the euro lines; once issued, the charge is never invoiced again.
 * - BeeL. holds one invoice per `external_ref` (the charge id) and replays a
 *   create sent again with the same `Idempotency-Key` (`antwork-invoice-{charge}`),
 *   so even two deliveries racing each other issue one invoice.
 * - A corrective's `external_ref` is the refund id, looked up before it is
 *   created, with the key `antwork-corrective-{refund}`.
 *
 * A failure is written on the record (`failed`, with the error) and thrown, so
 * the webhook answers 500 and Stripe delivers the event again; a charge this
 * code will not invoice on its own (`needs_attention`, with the reason) waits
 * for an admin. Both are listed by the admin route.
 *
 * Off until `BEEL_API_KEY` and `BEEL_COMPANY_ID` are set. A live key
 * (`beel_sk_live_…`) is refused unless `BEEL_ALLOW_LIVE=true`, so no
 * environment issues a real invoice by accident.
 */

export const BEEL_INVOICES = 'beel_invoices';
const CALL = { timeoutMs: 20_000 };

export type BeelRecordStatus = 'pending' | 'issued' | 'needs_attention' | 'failed';

export interface BeelCorrectiveRecord {
  status: 'issued' | 'failed';
  amount: number;
  beelInvoiceId?: string;
  beelNumber?: string | null;
  lastError?: string;
}

export interface BeelInvoiceRecord {
  chargeId: string;
  stripeInvoiceId: string;
  customerId: string | null;
  currency: string;
  amount: number;
  rate: EurRate;
  status: BeelRecordStatus;
  type?: 'STANDARD' | 'SIMPLIFIED';
  lines?: IssuedLine[];
  beelInvoiceId?: string;
  beelNumber?: string | null;
  reason?: NeedsAttentionReason;
  detail?: string;
  lastError?: string;
  attempts?: number;
  correctives?: Record<string, BeelCorrectiveRecord>;
}

interface BeelConfig {
  apiKey: string;
  companyId: string;
  baseUrl?: string;
}

/** The BeeL. settings, or null when invoicing through BeeL. is off here. Throws on a live key without `BEEL_ALLOW_LIVE`. */
export function beelConfig(env: NodeJS.ProcessEnv = process.env): BeelConfig | null {
  const apiKey = env.BEEL_API_KEY?.trim();
  const companyId = env.BEEL_COMPANY_ID?.trim();
  if (!apiKey || !companyId) return null;
  if (apiKey.startsWith('beel_sk_live_') && env.BEEL_ALLOW_LIVE !== 'true') {
    throw new Error('A live BeeL. key is set without BEEL_ALLOW_LIVE=true');
  }
  return { apiKey, companyId, ...(env.BEEL_API_URL?.trim() ? { baseUrl: env.BEEL_API_URL.trim() } : {}) };
}

type RequestOptions = { idempotencyKey?: string; timeoutMs?: number };

/** The slice of the SDK's `company(id).invoices` this file uses, so tests can stand in for it. */
export interface BeelCompanyInvoices {
  createOnce: (
    body: BeelInvoiceBody,
    params?: undefined,
    options?: RequestOptions
  ) => Promise<{ id: string; invoice_number?: string | null }>;
  createCorrective: (
    invoiceId: string,
    body: ReturnType<typeof planCorrective>,
    options?: RequestOptions
  ) => Promise<{ id: string; invoice_number?: string | null }>;
  list: (query: { external_ref: string }, options?: RequestOptions) => Promise<{ invoices: Array<{ id: string; type?: string; invoice_number?: string | null }> }>;
}

function defaultInvoices(config: BeelConfig): BeelCompanyInvoices {
  const beel = new BeeL({ apiKey: config.apiKey, ...(config.baseUrl ? { baseUrl: config.baseUrl } : {}) });
  return beel.company(config.companyId).invoices as unknown as BeelCompanyInvoices;
}

export interface SyncDeps {
  invoices?: BeelCompanyInvoices;
  ecb?: EcbRates;
}

export type SyncOutcome =
  | { skipped: 'not_configured' | 'no_invoice' | 'nothing_paid' }
  | { status: BeelRecordStatus; correctives: number };

const errorText = (error: unknown) =>
  error instanceof BeeLApiError
    ? `${error.statusCode} ${error.apiCode ?? ''}: ${error.message}`.slice(0, 500)
    : (error instanceof Error ? error.message : String(error)).slice(0, 500);

/** The Stripe invoice a charge paid, if any. */
async function stripeInvoiceIdForCharge(stripe: Stripe, charge: Stripe.Charge): Promise<string | null> {
  const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
  if (!pi) return null;
  const payments = await stripe.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: pi }, limit: 1 });
  const invoice = payments.data[0]?.invoice;
  return typeof invoice === 'string' ? invoice : (invoice?.id ?? null);
}

/** The charge that paid a Stripe invoice, if it was paid by card or another Stripe payment. */
export async function chargeIdForStripeInvoice(stripe: Stripe, invoiceId: string): Promise<string | null> {
  const payments = await stripe.invoicePayments.list({ invoice: invoiceId, limit: 10 });
  const paid = payments.data.find((p) => p.status === 'paid') ?? payments.data[0];
  const payment = paid?.payment;
  if (!payment) return null;
  if (payment.type === 'charge' && payment.charge) return typeof payment.charge === 'string' ? payment.charge : payment.charge.id;
  if (payment.type === 'payment_intent' && payment.payment_intent) {
    const piId = typeof payment.payment_intent === 'string' ? payment.payment_intent : payment.payment_intent.id;
    const pi = await stripe.paymentIntents.retrieve(piId);
    const charge = pi.latest_charge;
    return typeof charge === 'string' ? charge : (charge?.id ?? null);
  }
  return null;
}

async function lineFacts(stripe: Stripe, invoiceId: string): Promise<ChargeLineFact[]> {
  const rates = new Map<string, Stripe.TaxRate>();
  const rateOf = async (ref: string | Stripe.TaxRate) => {
    if (typeof ref !== 'string') return ref;
    if (!rates.has(ref)) rates.set(ref, await stripe.taxRates.retrieve(ref));
    return rates.get(ref)!;
  };
  const lines: ChargeLineFact[] = [];
  for await (const line of stripe.invoices.listLineItems(invoiceId, { limit: 100 })) {
    const discount = (line.discount_amounts ?? []).reduce((s, d) => s + d.amount, 0);
    const taxes = [];
    for (const tax of line.taxes ?? []) {
      const rate = tax.tax_rate_details?.tax_rate ? await rateOf(tax.tax_rate_details.tax_rate) : null;
      taxes.push({
        amount: tax.amount,
        taxableAmount: tax.taxable_amount,
        percentage: rate?.effective_percentage ?? rate?.percentage ?? 0,
        country: rate?.country?.toUpperCase() ?? null,
        taxabilityReason: tax.taxability_reason ?? null,
      });
    }
    lines.push({
      description: line.description ?? '',
      quantity: line.quantity ?? 1,
      amount: line.amount - discount,
      discount,
      taxInclusive: (line.taxes ?? []).some((t) => t.tax_behavior === 'inclusive'),
      taxes,
    });
  }
  return lines;
}

/** Everything the invoice needs to know about a charge, read from Stripe. */
export async function readChargeFacts(stripe: Stripe, charge: Stripe.Charge, stripeInvoiceId: string, ecb?: EcbRates): Promise<ChargeFacts> {
  const invoice = await stripe.invoices.retrieve(stripeInvoiceId);
  const address = invoice.customer_address;
  return {
    chargeId: charge.id,
    stripeInvoiceId,
    currency: charge.currency,
    amount: charge.amount,
    rate: await eurRateForCharge(charge, stripe, ecb),
    buyer: {
      name: invoice.customer_name ?? charge.billing_details?.name ?? null,
      email: invoice.customer_email ?? charge.billing_details?.email ?? null,
      address: address
        ? {
            line1: address.line1,
            line2: address.line2,
            postalCode: address.postal_code,
            city: address.city,
            state: address.state,
            country: address.country?.toUpperCase() ?? null,
          }
        : null,
      taxIds: (invoice.customer_tax_ids ?? []).map((t) => ({ type: t.type, value: t.value ?? '' })),
    },
    lines: await lineFacts(stripe, stripeInvoiceId),
  };
}

function refundFacts(refunds: Stripe.Refund[]): RefundFact[] {
  return refunds
    .filter((r) => r.status === 'succeeded' && r.amount > 0)
    .sort((a, b) => a.created - b.created)
    .map((r) => ({ refundId: r.id, amount: r.amount, reason: r.reason ?? null, created: r.created }));
}

/**
 * Issue the invoice of one paid charge, and a corrective for each of its
 * refunds, where BeeL. does not have them yet. Throws when BeeL. or Stripe
 * failed (after writing it on the record), so the caller's retry runs it again.
 */
export async function syncChargeInvoices(stripe: Stripe, chargeId: string, deps: SyncDeps = {}): Promise<SyncOutcome> {
  const config = beelConfig();
  if (!config && !deps.invoices) return { skipped: 'not_configured' };
  const invoices = deps.invoices ?? defaultInvoices(config!);

  const charge = await stripe.charges.retrieve(chargeId);
  if (charge.status !== 'succeeded' || charge.amount <= 0) return { skipped: 'nothing_paid' };

  const db = getAdminDb();
  const ref = db.collection(BEEL_INVOICES).doc(chargeId);
  let record = (await ref.get()).data() as BeelInvoiceRecord | undefined;

  // Anything not issued is planned again: a failure is retried, and a charge
  // that waited for an admin is read again from Stripe (a tax ID added since).
  if (!record || record.status !== 'issued') {
    const stripeInvoiceId = record?.stripeInvoiceId ?? (await stripeInvoiceIdForCharge(stripe, charge));
    if (!stripeInvoiceId) return { skipped: 'no_invoice' };
    const facts = await readChargeFacts(stripe, charge, stripeInvoiceId, deps.ecb);
    // A rate fixed on the first attempt stays: a retry days later invoices at the charge's rate, not that day's.
    if (record?.rate) facts.rate = record.rate;
    const plan = planInvoice(facts);
    const base: BeelInvoiceRecord = {
      chargeId,
      stripeInvoiceId,
      customerId: typeof charge.customer === 'string' ? charge.customer : (charge.customer?.id ?? null),
      currency: charge.currency,
      amount: charge.amount,
      rate: facts.rate,
      status: 'pending',
      attempts: (record?.attempts ?? 0) + 1,
      correctives: record?.correctives ?? {},
    };
    if (plan.kind === 'needs_attention') {
      record = { ...base, status: 'needs_attention', reason: plan.reason, detail: plan.detail };
      await ref.set({ ...record, updatedAt: FieldValue.serverTimestamp() });
      return { status: 'needs_attention', correctives: 0 };
    }
    record = { ...base, type: plan.type, lines: plan.lines };
    await ref.set({ ...record, updatedAt: FieldValue.serverTimestamp() });
    try {
      const issued = await invoices.createOnce(plan.body, undefined, { ...CALL, idempotencyKey: `antwork-invoice-${chargeId}` });
      record = { ...record, status: 'issued', beelInvoiceId: issued.id, beelNumber: issued.invoice_number ?? null };
      await ref.set({ ...record, lastError: FieldValue.delete(), issuedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    } catch (error) {
      await ref.set({ status: 'failed', lastError: errorText(error), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      throw error;
    }
  }

  if (record.status !== 'issued' || !record.beelInvoiceId || !record.type || !record.lines) {
    return { status: record.status, correctives: 0 };
  }

  const refunds = refundFacts((await stripe.refunds.list({ charge: chargeId, limit: 100 })).data);
  let issuedCorrectives = 0;
  for (const refund of refunds) {
    if (record.correctives?.[refund.refundId]?.status === 'issued') continue;
    const field = `correctives.${refund.refundId}`;
    try {
      const { invoices: found } = await invoices.list({ external_ref: refund.refundId }, CALL);
      const existing = found.find((i) => i.type === 'CORRECTIVE');
      const corrective =
        existing ??
        (await invoices.createCorrective(
          record.beelInvoiceId,
          planCorrective({ type: record.type, lines: record.lines, amount: record.amount, currency: record.currency, rate: record.rate }, refund),
          { ...CALL, idempotencyKey: `antwork-corrective-${refund.refundId}` }
        ));
      const entry: BeelCorrectiveRecord = { status: 'issued', amount: refund.amount, beelInvoiceId: corrective.id, beelNumber: corrective.invoice_number ?? null };
      record.correctives = { ...record.correctives, [refund.refundId]: entry };
      await ref.update({ [field]: entry, updatedAt: FieldValue.serverTimestamp() });
      issuedCorrectives++;
    } catch (error) {
      await ref.update({
        [field]: { status: 'failed', amount: refund.amount, lastError: errorText(error) },
        correctiveFailed: true,
        updatedAt: FieldValue.serverTimestamp(),
      });
      throw error;
    }
  }
  if (refunds.length > 0) await ref.update({ correctiveFailed: false, updatedAt: FieldValue.serverTimestamp() });
  return { status: 'issued', correctives: issuedCorrectives };
}

/** `invoice.payment_succeeded`: the charge that paid it, invoiced. */
export async function syncStripeInvoice(stripe: Stripe, invoice: Stripe.Invoice, deps?: SyncDeps): Promise<SyncOutcome> {
  if (!beelConfig() && !deps?.invoices) return { skipped: 'not_configured' };
  if (!invoice.id || !invoice.amount_paid) return { skipped: 'nothing_paid' };
  const chargeId = await chargeIdForStripeInvoice(stripe, invoice.id);
  if (!chargeId) return { skipped: 'no_invoice' };
  return syncChargeInvoices(stripe, chargeId, deps);
}

/** What an admin needs to act on: charges that failed or that wait for a decision. */
export async function beelInvoicesNeedingAction(): Promise<Array<BeelInvoiceRecord & { id: string }>> {
  const col = getAdminDb().collection(BEEL_INVOICES);
  const snaps = await Promise.all([
    col.where('status', '==', 'failed').get(),
    col.where('status', '==', 'needs_attention').get(),
    col.where('status', '==', 'pending').get(),
    col.where('correctiveFailed', '==', true).get(),
  ]);
  const rows = new Map<string, BeelInvoiceRecord & { id: string }>();
  for (const snap of snaps) for (const d of snap.docs) rows.set(d.id, { id: d.id, ...(d.data() as BeelInvoiceRecord) });
  return [...rows.values()];
}
