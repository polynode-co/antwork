import type Stripe from 'stripe';
import { FieldValue } from 'firebase-admin/firestore';
import { getAdminDb } from '@/lib/firebase-admin';
import { log } from '@/lib/log';
import { eurRateForCharge, type EcbRates, type EurRate } from './exchange-rate';
import { isInternalCharge } from './internal-charge';
import {
  invoiceTotals,
  planCorrective,
  planInvoice,
  type ChargeFacts,
  type ChargeLineFact,
  type InvoiceBuyer,
  type InvoiceLine,
  type InvoiceType,
  type NeedsAttentionReason,
  type RefundFact,
} from './invoice-plan';
import {
  createBody,
  spanishDate,
  verifactiConfig,
  verifactiProvider,
  VerifactiError,
  type RecordState,
  type RecordStatus,
  type TicketbaiProvider,
} from './verifacti';

/**
 * Every paid Stripe charge gets a TicketBAI invoice (Bizkaia, Batuz LROE 240)
 * through Verifacti, in euros, and every refund of it an accepted corrective.
 *
 * `syncChargeInvoices(chargeId)` is the one entry point, from
 * `invoice.payment_succeeded`, `charge.refunded`, the Verifacti webhook, the
 * reconcile cron and the admin route. It is idempotent, and it carries one
 * charge as far as it can go:
 *
 * 1. Plan the invoice from Stripe (`invoice-plan.ts`). A charge the code will
 *    not invoice on its own waits for an admin (`needsAttention`) and spends
 *    no number.
 * 2. Reserve its number: an atomic counter per series and year
 *    (`ticketbai_counters/{series}-{year}`), written in the same transaction
 *    as the document on the charge's record. A failed call keeps the number
 *    for its retry; no number is reused or skipped. Series: F full, S
 *    simplified, R corrects an F, RS corrects an S.
 * 3. Send it, with `Idempotency-Key` built from the charge id and the issue
 *    date only. Verifacti answers a number it already has under another key
 *    with a 200 and a QR that Batuz then rejects as a duplicate, so the key is
 *    never random. A send that failed on an earlier day first asks Verifacti
 *    for the invoice by series, number and date (keys last 24 hours), and is
 *    issued today otherwise, with the charge's day as the operation date.
 * 4. Read Batuz's answer (Verifacti's webhook, or `GET /ticketbai/status`
 *    here and in the reconcile cron; Stripe's webhook sends and does not wait
 *    for it, `awaitAnswer`): pending, accepted, accepted with errors,
 *    rejected or cancelled.
 * 5. Each refund, once the invoice is accepted: a corrective by differences
 *    (R1 for a full invoice, R5 for a simplified one) for what was refunded,
 *    capped at what is left on the charge.
 * 6. Only where `TICKETBAI_CUSTOMER_DOCUMENTS=on` (`ticketbaiCustomerDocuments`):
 *    each document accepted by Batuz is emailed to the buyer once, with the
 *    PDF (`invoice-pdf.ts`). Never before: a 200 from Verifacti is not
 *    accepted. Elsewhere the document is marked `emailSkipped`, and the
 *    customer sees only Stripe's own invoices and receipts.
 *
 * A charge held for another EU country's VAT stays held, unless an admin has it
 * invoiced with Spanish VAT on the same total (`foreign-vat-as-spanish.ts`,
 * `foreignEuVatAsSpanish` here). The record then carries
 * `foreignVatAsSpanish`, and none of its documents ever reaches the buyer:
 * not by email, not in Settings · Invoices, not as a PDF.
 *
 * The record `ticketbai_invoices/{chargeId}` holds it all, with an `outcome`
 * the admin list and the reconcile cron query by.
 *
 * Off unless `TICKETBAI_INVOICING=on` and `VERIFACTI_API_KEY` are set
 * (`verifactiConfig`); a live key also needs `VERIFACTI_ALLOW_LIVE=true`.
 */

export const TICKETBAI_INVOICES = 'ticketbai_invoices';
export const TICKETBAI_COUNTERS = 'ticketbai_counters';

/** A document's state: `reserved` holds a number not (yet) accepted by Verifacti; the rest is Batuz's answer. */
export type DocumentStatus = 'reserved' | RecordState;

export interface TaxDocument {
  series: string;
  number: string;
  /** `DD-MM-YYYY`. */
  issueDate: string;
  /** `DD-MM-YYYY`, the day of the charge or refund. */
  operationDate: string;
  type: InvoiceType;
  lines: InvoiceLine[];
  /** Euros, tax included; negative on a corrective. */
  total: number;
  note: string | null;
  corrects: { code: 'R1' | 'R5'; series: string; number: string; issueDate: string } | null;
  status: DocumentStatus;
  /** Calls made to send it. */
  attempts: number;
  /** Times an admin sent it again after Batuz rejected it. */
  resends: number;
  providerId: string | null;
  tbai: string | null;
  url: string | null;
  /** The TicketBAI QR, base64 PNG, as Verifacti returned it. */
  qr: string | null;
  /** Batuz's message on a rejected or accepted-with-errors record. */
  error: string | null;
  /** The last failed call to Verifacti. */
  lastError: string | null;
  sentAt: string | null;
  statusAt: string | null;
  emailedAt: string | null;
  emailClaimedAt: string | null;
  emailError: string | null;
  /**
   * Not emailed, because customer documents were off when it was accepted or
   * the charge is invoiced with Spanish VAT in place of another EU country's
   * (`foreignVatAsSpanish`); final, never sent later.
   */
  emailSkipped?: boolean;
  /** A corrective's refund, minor units of the charge currency. */
  refundId?: string;
  refundAmount?: number;
  /** An admin's cancellation of an invoice issued in error. */
  cancellation?: { providerId: string; status: RecordState; tbai: string | null; requestedAt: string } | null;
}

/**
 * How a charge stands, in one word: `failed` (a call failed, Batuz rejected a
 * document or accepted it with errors, or a refund cannot be corrected),
 * `needs_attention` (waits for an admin's decision), `waiting` (an answer or
 * a step is still due), `done`.
 */
export type ChargeOutcome = 'failed' | 'needs_attention' | 'waiting' | 'done';

export interface ChargeInvoiceRecord {
  chargeId: string;
  stripeInvoiceId: string;
  customerId: string | null;
  currency: string;
  /** The charge, minor units. */
  amount: number;
  /** When the charge was made, unix seconds. */
  created: number;
  rate: EurRate;
  locale: 'en' | 'es';
  buyer: InvoiceBuyer | null;
  needsAttention: { reason: NeedsAttentionReason; detail: string } | null;
  invoice: TaxDocument | null;
  correctives: Record<string, TaxDocument>;
  /** What the correctives so far refund, minor units. */
  refunded: number;
  /** A refund that could not be corrected (more than is left on the charge). */
  refundIssue: string | null;
  /** Every Verifacti record id of the charge, for the webhook to find it. */
  providerIds: string[];
  outcome: ChargeOutcome;
  /** ISO time the charge stopped being done, for "not accepted within a day". */
  waitingSince: string | null;
  /**
   * An admin had this charge, held for another EU country's VAT, invoiced with
   * Spanish VAT on the same total. Its documents are kept from the buyer.
   */
  foreignVatAsSpanish?: boolean;
}

export interface SyncDeps {
  provider?: TicketbaiProvider;
  ecb?: EcbRates;
  now?: () => Date;
  /** Sends one accepted document to the buyer. Defaults to `sendTaxDocumentEmail`. */
  email?: (record: ChargeInvoiceRecord, doc: TaxDocument) => Promise<void>;
  /** Whether accepted documents are emailed to the buyer. Defaults to `ticketbaiCustomerDocuments()`. */
  customerDocuments?: boolean;
  /** How long to wait after a send before reading Batuz's answer once; 0 skips the read. */
  settleMs?: number;
  /**
   * `false` leaves a document sent in this run pending, for Verifacti's webhook
   * or the reconcile cron to read Batuz's answer: for a caller that must
   * answer fast (Stripe gives up on a webhook after 10 s). Defaults to true.
   */
  awaitAnswer?: boolean;
}

export type SyncOutcome =
  | { skipped: 'not_configured' | 'no_invoice' | 'nothing_paid' }
  | { outcome: ChargeOutcome; sent: number };

export interface SyncOptions {
  /** An admin's: send again each document Batuz rejected, under the same number. */
  resendRejected?: boolean;
  /**
   * An admin's: invoice a charge held for another EU country's VAT with Spanish
   * VAT on the same total. Changes nothing for a charge planned any other way.
   */
  foreignEuVatAsSpanish?: boolean;
}

const SENT_STATES: ReadonlySet<DocumentStatus> = new Set(['accepted', 'accepted_with_errors']);
const DEFAULT_SETTLE_MS = 4000;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);
const iso = (d: Date) => d.toISOString();

function defaultProvider(): TicketbaiProvider | null {
  const config = verifactiConfig();
  return config ? verifactiProvider(config) : null;
}

/** Whether TicketBAI invoicing is on here (or a test provider was given). */
export function ticketbaiEnabled(deps: SyncDeps = {}): boolean {
  return !!deps.provider || !!verifactiConfig();
}

/**
 * Whether customers get their TicketBAI documents at all: the email of each
 * accepted one, the links in Settings · Invoices and the PDF route. Only with
 * `TICKETBAI_CUSTOMER_DOCUMENTS=on` (dev, for the end-to-end test). Off by
 * default: customers see only Stripe's invoices and receipts, and the
 * TicketBAI documents are for the tax filing.
 */
export function ticketbaiCustomerDocuments(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TICKETBAI_CUSTOMER_DOCUMENTS?.trim() === 'on';
}

/** The series of a document, with this environment's prefix. */
export function seriesFor(prefix: string, type: InvoiceType, corrective: boolean): string {
  return `${prefix}${corrective ? (type === 'simplified' ? 'RS' : 'R') : type === 'simplified' ? 'S' : 'F'}`;
}

/** The outcome of a record, from its documents. */
export function chargeOutcome(record: Pick<ChargeInvoiceRecord, 'needsAttention' | 'invoice' | 'correctives' | 'refundIssue'>): ChargeOutcome {
  if (record.needsAttention) return 'needs_attention';
  const docs = [record.invoice, ...Object.values(record.correctives ?? {})].filter((d): d is TaxDocument => !!d);
  const failed = (d: TaxDocument) =>
    (d.status === 'reserved' && !!d.lastError) || d.status === 'rejected' || d.status === 'accepted_with_errors' || d.cancellation?.status === 'rejected';
  if (record.refundIssue || docs.some(failed)) return 'failed';
  const waiting = (d: TaxDocument) =>
    d.status === 'reserved' || d.status === 'pending' || d.cancellation?.status === 'pending' || (SENT_STATES.has(d.status) && !d.emailedAt && !d.emailSkipped && d.emailError !== 'no_email');
  if (!record.invoice || docs.some(waiting)) return 'waiting';
  return 'done';
}

/** The Stripe invoice a charge paid, if any. */
export async function stripeInvoiceIdForCharge(stripe: Stripe, charge: Stripe.Charge): Promise<string | null> {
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

/** Everything the invoice needs to know about a charge, read from Stripe, and the buyer's language. */
export async function readChargeFacts(
  stripe: Stripe,
  charge: Stripe.Charge,
  stripeInvoiceId: string,
  ecb?: EcbRates
): Promise<ChargeFacts & { locale: 'en' | 'es' }> {
  const customerId = typeof charge.customer === 'string' ? charge.customer : (charge.customer?.id ?? null);
  // Independent reads, together: this runs inside Stripe's webhook, which has 10 s.
  const [invoice, customer, rate, lines] = await Promise.all([
    stripe.invoices.retrieve(stripeInvoiceId),
    customerId
      ? stripe.customers.retrieve(customerId).catch(
          // error-reporting: log-only — the language falls back to the buyer's country.
          () => null
        )
      : null,
    eurRateForCharge(charge, stripe, ecb),
    lineFacts(stripe, stripeInvoiceId),
  ]);
  const address = invoice.customer_address;
  const country = address?.country?.toUpperCase() ?? null;
  let preferred: string | null = null;
  if (customer && !('deleted' in customer && customer.deleted)) preferred = (customer as Stripe.Customer).preferred_locales?.[0] ?? null;
  const locale: 'en' | 'es' = preferred ? (preferred.toLowerCase().startsWith('es') ? 'es' : 'en') : country === 'ES' ? 'es' : 'en';
  return {
    chargeId: charge.id,
    stripeInvoiceId,
    currency: charge.currency,
    amount: charge.amount,
    created: charge.created,
    rate,
    locale,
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
            country,
          }
        : null,
      taxIds: (invoice.customer_tax_ids ?? []).map((t) => ({ type: t.type, value: t.value ?? '' })),
    },
    lines,
  };
}

function refundFacts(refunds: Stripe.Refund[]): RefundFact[] {
  return refunds
    .filter((r) => r.status === 'succeeded' && r.amount > 0)
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id))
    .map((r) => ({ refundId: r.id, amount: r.amount, created: r.created }));
}

function newDocument(
  fields: Pick<TaxDocument, 'series' | 'issueDate' | 'operationDate' | 'type' | 'lines' | 'note' | 'corrects'> &
    Partial<Pick<TaxDocument, 'refundId' | 'refundAmount'>>,
  number: string
): TaxDocument {
  return {
    ...fields,
    number,
    total: invoiceTotals(fields.lines).total,
    status: 'reserved',
    attempts: 0,
    resends: 0,
    providerId: null,
    tbai: null,
    url: null,
    qr: null,
    error: null,
    lastError: null,
    sentAt: null,
    statusAt: null,
    emailedAt: null,
    emailClaimedAt: null,
    emailError: null,
    cancellation: null,
  };
}

const docPath = (refundId: string | null) => (refundId ? `correctives.${refundId}` : 'invoice');
const docOf = (record: ChargeInvoiceRecord, refundId: string | null) => (refundId ? record.correctives?.[refundId] : record.invoice) ?? null;

/**
 * A document with its number, reserved in one transaction with the series
 * counter: the document is written on the record only with a number, and the
 * counter moves only when the document is written. A document already there
 * keeps its number.
 */
async function reserveDocument(
  ref: FirebaseFirestore.DocumentReference,
  refundId: string | null,
  fields: Parameters<typeof newDocument>[0],
  extra: Record<string, unknown> = {}
): Promise<TaxDocument> {
  const db = getAdminDb();
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const current = docOf((snap.data() ?? {}) as ChargeInvoiceRecord, refundId);
    if (current) return current;
    const year = fields.issueDate.slice(-4);
    const counterRef = db.collection(TICKETBAI_COUNTERS).doc(`${fields.series}-${year}`);
    const counter = await tx.get(counterRef);
    const next = Number(counter.data()?.next ?? 1);
    const doc = newDocument(fields, `${year}-${String(next).padStart(6, '0')}`);
    tx.set(counterRef, { series: fields.series, year, next: next + 1, updatedAt: FieldValue.serverTimestamp() });
    tx.update(ref, { [docPath(refundId)]: doc, ...extra, updatedAt: FieldValue.serverTimestamp() });
    return doc;
  });
}

async function patchDocument(ref: FirebaseFirestore.DocumentReference, refundId: string | null, patch: Partial<TaxDocument>, extra: Record<string, unknown> = {}) {
  const path = docPath(refundId);
  const update: Record<string, unknown> = { ...extra, updatedAt: FieldValue.serverTimestamp() };
  for (const [key, value] of Object.entries(patch)) update[`${path}.${key}`] = value;
  await ref.update(update);
}

async function readRecord(ref: FirebaseFirestore.DocumentReference): Promise<ChargeInvoiceRecord | null> {
  const snap = await ref.get();
  return snap.exists ? (snap.data() as ChargeInvoiceRecord) : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

class Runner {
  /** The documents sent in this run, by refund id (null: the invoice). */
  readonly sentNow = new Set<string | null>();
  constructor(
    readonly stripe: Stripe,
    readonly ref: FirebaseFirestore.DocumentReference,
    readonly provider: TicketbaiProvider,
    readonly deps: SyncDeps
  ) {}

  now() {
    return this.deps.now?.() ?? new Date();
  }

  /** Apply a status Verifacti reported to a document. */
  async applyStatus(refundId: string | null, status: Pick<RecordStatus, 'state' | 'tbai' | 'url' | 'error'> & { qr?: string | null }) {
    await patchDocument(this.ref, refundId, {
      status: status.state,
      ...(status.tbai ? { tbai: status.tbai } : {}),
      ...(status.url ? { url: status.url } : {}),
      ...(status.qr ? { qr: status.qr } : {}),
      error: status.error,
      statusAt: iso(this.now()),
    });
  }

  /**
   * Send a document holding its number, unless Verifacti already has it. The
   * key is the charge or refund id and the issue date (and the resend count
   * after a rejection), so a retry the same day is replayed, never doubled.
   */
  async send(record: ChargeInvoiceRecord, refundId: string | null): Promise<void> {
    const doc = docOf(record, refundId);
    if (!doc || doc.status !== 'reserved') return;
    const today = spanishDate(this.now());
    let issueDate = doc.issueDate;
    if (issueDate !== today) {
      // A send on an earlier day may have reached Verifacti before it failed: its key is gone, so look the number up first.
      if (doc.attempts > 0 && doc.resends === 0) {
        const found = await this.provider.find({ series: doc.series, number: doc.number, issueDate });
        if (found) {
          await this.applyStatus(refundId, found);
          return;
        }
      }
      issueDate = today;
    }
    const sending: TaxDocument = { ...doc, issueDate };
    const key = `antwork-${refundId ?? record.chargeId}-${issueDate}${doc.resends > 0 ? `-r${doc.resends}` : ''}`;
    try {
      const created = await this.provider.create(createBody({ ...sending, buyer: record.buyer ?? { name: null, email: null, address: null, id: null } }), key);
      await patchDocument(
        this.ref,
        refundId,
        {
          issueDate,
          status: created.state,
          providerId: created.uuid,
          tbai: created.tbai,
          url: created.url,
          qr: created.qr,
          error: null,
          lastError: null,
          attempts: doc.attempts + 1,
          sentAt: iso(this.now()),
        },
        { providerIds: FieldValue.arrayUnion(created.uuid) }
      );
      this.sentNow.add(refundId);
    } catch (error) {
      await patchDocument(this.ref, refundId, { issueDate, attempts: doc.attempts + 1, lastError: errorText(error) });
      throw error;
    }
  }

  /** Read Batuz's answer for a document still pending, and for a cancellation still pending. */
  async refresh(record: ChargeInvoiceRecord, refundId: string | null): Promise<void> {
    const doc = docOf(record, refundId);
    if (!doc) return;
    if (this.deps.awaitAnswer === false && this.sentNow.has(refundId)) return;
    try {
      if (doc.status === 'pending' && doc.providerId) await this.applyStatus(refundId, await this.provider.status(doc.providerId));
      if (doc.cancellation?.status === 'pending') {
        const status = await this.provider.status(doc.cancellation.providerId);
        const cancelled = status.state === 'cancelled' || status.state === 'accepted';
        await patchDocument(this.ref, refundId, {
          cancellation: { ...doc.cancellation, status: cancelled ? 'cancelled' : status.state, tbai: status.tbai ?? doc.cancellation.tbai },
          ...(cancelled ? { status: 'cancelled' as const, statusAt: iso(this.now()) } : {}),
        });
      }
    } catch (error) {
      // error-reporting: log-only — read again on the next run; the record keeps the last state it had.
      log.warn('ticketbai status read failed', { scope: 'billing.ticketbai', chargeId: record.chargeId, refundId, error: errorText(error) });
    }
  }

  /** Email each accepted document once. Claimed in a transaction, so a webhook and a sync racing send one email. */
  async emailAccepted(record: ChargeInvoiceRecord, refundId: string | null): Promise<void> {
    const doc = docOf(record, refundId);
    if (!doc || !SENT_STATES.has(doc.status) || doc.emailedAt || doc.emailClaimedAt || doc.emailSkipped) return;
    if (record.foreignVatAsSpanish || !(this.deps.customerDocuments ?? ticketbaiCustomerDocuments())) {
      await patchDocument(this.ref, refundId, { emailSkipped: true, emailError: null });
      return;
    }
    if (!record.buyer?.email) {
      await patchDocument(this.ref, refundId, { emailError: 'no_email' });
      return;
    }
    const db = getAdminDb();
    const claimed = await db.runTransaction(async (tx) => {
      const snap = await tx.get(this.ref);
      const current = docOf(snap.data() as ChargeInvoiceRecord, refundId);
      if (!current || current.emailedAt || current.emailClaimedAt) return false;
      tx.update(this.ref, { [`${docPath(refundId)}.emailClaimedAt`]: iso(this.now()) });
      return true;
    });
    if (!claimed) return;
    try {
      const send = this.deps.email ?? (await import('./tax-document-email')).sendTaxDocumentEmail;
      await send(record, doc);
      await patchDocument(this.ref, refundId, { emailedAt: iso(this.now()), emailError: null });
    } catch (error) {
      // error-reporting: log-only — the claim is released and the next run sends it again.
      log.warn('ticketbai invoice email failed', { scope: 'billing.ticketbai', chargeId: record.chargeId, refundId, error: errorText(error) });
      await patchDocument(this.ref, refundId, { emailClaimedAt: null, emailError: errorText(error) });
    }
  }
}

/**
 * Carry one paid charge as far as it goes: its invoice, a corrective for each
 * refund, Batuz's answers, the emails. Throws when Verifacti or Stripe failed
 * (after writing it on the record), so the caller's retry runs it again.
 */
export async function syncChargeInvoices(stripe: Stripe, chargeId: string, deps: SyncDeps = {}, options: SyncOptions = {}): Promise<SyncOutcome> {
  const provider = deps.provider ?? defaultProvider();
  if (!provider) return { skipped: 'not_configured' };

  const charge = await stripe.charges.retrieve(chargeId);
  if (charge.status !== 'succeeded' || charge.amount <= 0) return { skipped: 'nothing_paid' };

  const ref = getAdminDb().collection(TICKETBAI_INVOICES).doc(chargeId);
  const runner = new Runner(stripe, ref, provider, deps);
  let record = await readRecord(ref);

  // No invoice yet: plan it (again, for a charge that waited for an admin: a tax ID may have been added since).
  if (!record?.invoice) {
    const stripeInvoiceId = record?.stripeInvoiceId ?? (await stripeInvoiceIdForCharge(stripe, charge));
    if (!stripeInvoiceId) return { skipped: 'no_invoice' };
    const facts = await readChargeFacts(stripe, charge, stripeInvoiceId, deps.ecb);
    // A rate fixed on the first attempt stays: a retry days later invoices at the charge's rate, not that day's.
    if (record?.rate) facts.rate = record.rate;
    const held = planInvoice(facts);
    // Only a charge the plan holds for another EU country's VAT, and only on an admin's word (kept on the record for a retry).
    const asSpanish =
      (options.foreignEuVatAsSpanish === true || record?.foreignVatAsSpanish === true) && held.kind === 'needs_attention' && held.reason === 'other_eu_vat';
    const plan = asSpanish ? planInvoice(facts, { foreignEuVatAsSpanish: true }) : held;
    const base: ChargeInvoiceRecord = {
      chargeId,
      stripeInvoiceId,
      customerId: typeof charge.customer === 'string' ? charge.customer : (charge.customer?.id ?? null),
      currency: charge.currency,
      amount: charge.amount,
      created: charge.created,
      rate: facts.rate,
      locale: facts.locale,
      buyer: plan.kind === 'issue' ? plan.buyer : null,
      needsAttention: plan.kind === 'needs_attention' ? { reason: plan.reason, detail: plan.detail } : null,
      invoice: null,
      correctives: record?.correctives ?? {},
      refunded: record?.refunded ?? 0,
      refundIssue: null,
      providerIds: record?.providerIds ?? [],
      outcome: plan.kind === 'needs_attention' ? 'needs_attention' : 'waiting',
      waitingSince: record?.waitingSince ?? iso(runner.now()),
      ...(asSpanish && plan.kind === 'issue' ? { foreignVatAsSpanish: true } : {}),
    };
    await ref.set({ ...base, updatedAt: FieldValue.serverTimestamp() });
    if (plan.kind === 'needs_attention') return { outcome: 'needs_attention', sent: 0 };
    const today = spanishDate(runner.now());
    await reserveDocument(ref, null, {
      series: seriesFor(provider.seriesPrefix, plan.type, false),
      issueDate: today,
      operationDate: spanishDate(new Date(charge.created * 1000)),
      type: plan.type,
      lines: plan.lines,
      note: plan.note,
      corrects: null,
    });
    record = (await readRecord(ref))!;
  }

  if (options.resendRejected) await markRejectedForResend(ref, record);
  record = (await readRecord(ref))!;

  await runner.send(record, null);
  await settleThenRefresh(runner, ref, null);
  record = (await readRecord(ref))!;

  // Refunds: correctives only once Batuz holds the invoice they correct.
  const invoice = record.invoice!;
  if (SENT_STATES.has(invoice.status)) {
    const refunds = refundFacts((await stripe.refunds.list({ charge: chargeId, limit: 100 })).data);
    for (const refund of refunds) {
      record = (await readRecord(ref))!;
      if (!record.correctives?.[refund.refundId]) {
        const plan = planCorrective(
          { type: invoice.type, lines: invoice.lines, amount: record.amount, currency: record.currency, rate: record.rate },
          record.refunded ?? 0,
          refund
        );
        if (plan.kind === 'over_refund') {
          await ref.update({ refundIssue: `${refund.refundId}: ${plan.detail}`, updatedAt: FieldValue.serverTimestamp() });
          continue;
        }
        await reserveDocument(
          ref,
          refund.refundId,
          {
            series: seriesFor(provider.seriesPrefix, invoice.type, true),
            issueDate: spanishDate(runner.now()),
            operationDate: spanishDate(new Date(refund.created * 1000)),
            type: invoice.type,
            lines: plan.lines,
            note: plan.note,
            corrects: { code: plan.code, series: invoice.series, number: invoice.number, issueDate: invoice.issueDate },
            refundId: refund.refundId,
            refundAmount: refund.amount,
          },
          { refunded: FieldValue.increment(refund.amount) }
        );
        record = (await readRecord(ref))!;
      }
      await runner.send(record, refund.refundId);
      await settleThenRefresh(runner, ref, refund.refundId);
    }
  }

  record = (await readRecord(ref))!;
  for (const refundId of [null, ...Object.keys(record.correctives ?? {})]) {
    await runner.refresh(record, refundId);
  }
  record = (await readRecord(ref))!;
  for (const refundId of [null, ...Object.keys(record.correctives ?? {})]) {
    await runner.emailAccepted(record, refundId);
  }
  record = (await readRecord(ref))!;
  return { outcome: await writeOutcome(ref, record, runner.now()), sent: runner.sentNow.size };
}

/**
 * After a send, Batuz answers within seconds: wait once (`settleMs`, 0 reads at
 * once) and read it, so most documents settle in the same run. A document sent
 * by an earlier run has had its seconds and is read at once; with
 * `awaitAnswer: false` one sent in this run is not read at all.
 */
async function settleThenRefresh(runner: Runner, ref: FirebaseFirestore.DocumentReference, refundId: string | null) {
  const sentNow = runner.sentNow.has(refundId);
  if (sentNow && runner.deps.awaitAnswer === false) return;
  const record = (await readRecord(ref))!;
  const doc = docOf(record, refundId);
  if (doc?.status !== 'pending') return;
  const ms = sentNow ? (runner.deps.settleMs ?? DEFAULT_SETTLE_MS) : 0;
  if (ms > 0) await sleep(ms);
  await runner.refresh(record, refundId);
}

async function markRejectedForResend(ref: FirebaseFirestore.DocumentReference, record: ChargeInvoiceRecord) {
  for (const refundId of [null, ...Object.keys(record.correctives ?? {})]) {
    const doc = docOf(record, refundId);
    if (doc?.status === 'rejected') await patchDocument(ref, refundId, { status: 'reserved', resends: doc.resends + 1, error: null });
  }
}

async function writeOutcome(ref: FirebaseFirestore.DocumentReference, record: ChargeInvoiceRecord, now: Date): Promise<ChargeOutcome> {
  const outcome = chargeOutcome(record);
  const waitingSince = outcome === 'done' ? null : (record.waitingSince ?? iso(now));
  await ref.update({ outcome, waitingSince, updatedAt: FieldValue.serverTimestamp() });
  return outcome;
}

/** `invoice.payment_succeeded`: the charge that paid it, invoiced. */
export async function syncStripeInvoice(stripe: Stripe, invoice: Stripe.Invoice, deps: SyncDeps = {}): Promise<SyncOutcome> {
  if (!ticketbaiEnabled(deps)) return { skipped: 'not_configured' };
  if (!invoice.id || !invoice.amount_paid) return { skipped: 'nothing_paid' };
  const chargeId = await chargeIdForStripeInvoice(stripe, invoice.id);
  if (!chargeId) return { skipped: 'no_invoice' };
  return syncChargeInvoices(stripe, chargeId, deps);
}

/**
 * Cancel (anulación) the invoice of a charge, for an invoice issued in error
 * only: never for a refund, which gets a corrective. Refused when the invoice
 * is not accepted or already has correctives. The number is not reused; a
 * charge whose invoice was cancelled is not invoiced again by itself.
 */
export async function cancelChargeInvoice(chargeId: string, deps: SyncDeps = {}): Promise<{ cancelled: boolean; reason?: string }> {
  const provider = deps.provider ?? defaultProvider();
  if (!provider) return { cancelled: false, reason: 'not_configured' };
  const ref = getAdminDb().collection(TICKETBAI_INVOICES).doc(chargeId);
  const record = await readRecord(ref);
  const invoice = record?.invoice;
  if (!record || !invoice) return { cancelled: false, reason: 'no_invoice' };
  if (invoice.cancellation) return { cancelled: invoice.status === 'cancelled', reason: 'already_requested' };
  if (!SENT_STATES.has(invoice.status)) return { cancelled: false, reason: 'not_accepted' };
  if (Object.keys(record.correctives ?? {}).length > 0) return { cancelled: false, reason: 'has_correctives' };
  const now = deps.now?.() ?? new Date();
  const created = await provider.cancel({ series: invoice.series, number: invoice.number, issueDate: invoice.issueDate }, `antwork-cancel-${chargeId}`);
  await patchDocument(
    ref,
    null,
    { cancellation: { providerId: created.uuid, status: created.state, tbai: created.tbai, requestedAt: iso(now) } },
    { providerIds: FieldValue.arrayUnion(created.uuid) }
  );
  const runner = new Runner({} as Stripe, ref, provider, deps);
  const settle = deps.settleMs ?? DEFAULT_SETTLE_MS;
  if (settle > 0) await sleep(settle);
  await runner.refresh((await readRecord(ref))!, null);
  const after = (await readRecord(ref))!;
  await writeOutcome(ref, after, now);
  return { cancelled: after.invoice?.status === 'cancelled' };
}

/**
 * A Verifacti webhook's records: each one's answer written on the document it
 * belongs to, then that charge carried on (correctives waiting for it, emails).
 * Records of no charge here are ignored.
 */
export async function applyProviderStatuses(
  stripe: Stripe | null,
  statuses: Array<{ uuid: string; state: RecordState; tbai: string | null; url: string | null; error: string | null }>,
  deps: SyncDeps = {}
): Promise<{ applied: number }> {
  const col = getAdminDb().collection(TICKETBAI_INVOICES);
  let applied = 0;
  const charges = new Set<string>();
  for (const status of statuses) {
    const snap = await col.where('providerIds', 'array-contains', status.uuid).limit(1).get();
    const found = snap.docs[0];
    if (!found) continue;
    const record = found.data() as ChargeInvoiceRecord;
    for (const refundId of [null, ...Object.keys(record.correctives ?? {})]) {
      const doc = docOf(record, refundId);
      if (!doc) continue;
      const runner = new Runner({} as Stripe, found.ref, deps.provider ?? ({} as TicketbaiProvider), deps);
      if (doc.providerId === status.uuid) {
        await runner.applyStatus(refundId, status);
        applied++;
      } else if (doc.cancellation?.providerId === status.uuid) {
        const cancelled = status.state === 'cancelled' || status.state === 'accepted';
        await patchDocument(found.ref, refundId, {
          cancellation: { ...doc.cancellation, status: cancelled ? 'cancelled' : status.state, tbai: status.tbai ?? doc.cancellation.tbai },
          ...(cancelled ? { status: 'cancelled' as const } : {}),
        });
        applied++;
      }
    }
    charges.add(found.id);
  }
  for (const chargeId of charges) {
    if (stripe) await syncChargeInvoices(stripe, chargeId, deps);
  }
  return { applied };
}

export type AdminRow = ChargeInvoiceRecord & { id: string };

/** Drop what an admin list does not need (the QR images), and keep the rest. */
function adminRow(id: string, data: ChargeInvoiceRecord): AdminRow {
  const strip = (d: TaxDocument | null) => (d ? { ...d, qr: d.qr ? '[png]' : null } : null);
  return {
    ...data,
    id,
    invoice: strip(data.invoice),
    correctives: Object.fromEntries(Object.entries(data.correctives ?? {}).map(([k, v]) => [k, strip(v)!])),
  };
}

async function rowsWithOutcome(outcomes: ChargeOutcome[]): Promise<AdminRow[]> {
  const col = getAdminDb().collection(TICKETBAI_INVOICES);
  const snaps = await Promise.all(outcomes.map((o) => col.where('outcome', '==', o).get()));
  const rows = new Map<string, AdminRow>();
  for (const snap of snaps) for (const d of snap.docs) rows.set(d.id, adminRow(d.id, d.data() as ChargeInvoiceRecord));
  return [...rows.values()];
}

/** What an admin needs to act on: charges that failed, that wait for a decision, or whose answer is still due. */
export async function ticketbaiInvoicesNeedingAction(): Promise<AdminRow[]> {
  return rowsWithOutcome(['failed', 'needs_attention', 'waiting']);
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the reconcile invoices a paid charge without a record by itself. */
const MISSING_LOOKBACK_DAYS = 3;
/** A charge younger than this is still in its own webhook's hands. */
const MISSING_GRACE_MS = 60 * 60 * 1000;
/** The first day the reconcile checks charges from, unless `TICKETBAI_RECONCILE_SINCE` says another. */
const RECONCILE_SINCE_DEFAULT = '2026-10-16';

/**
 * The day (UTC) from which every paid charge must have its invoice:
 * `TICKETBAI_RECONCILE_SINCE` (`YYYY-MM-DD`), or the default. Moving it
 * forward shortens the nightly listing once the older charges are settled.
 */
export function reconcileSince(env: NodeJS.ProcessEnv = process.env): Date {
  const value = env.TICKETBAI_RECONCILE_SINCE?.trim() ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : RECONCILE_SINCE_DEFAULT;
  return new Date(`${day}T00:00:00Z`);
}

export interface ReconcileResult {
  checked: number;
  failed: number;
  /** Paid charges of the last days found without a record, and invoiced now. */
  missing: string[];
  /** Older paid charges, since `reconcileSince`, with no record: a gap for the admin's backfill, not invoiced here. */
  uninvoiced: string[];
  /** Charges not done a day after they stopped being done. */
  stale: string[];
}

/**
 * The polling fallback and the watchdog, for the reconcile cron: every charge
 * still waiting is run again (Batuz's answer read, the next step taken), every
 * paid charge of the last days without a record is invoiced, and what is still
 * not done after a day, or was missing, is logged as one
 * `ticketbai_invoices_need_attention` line (ids only) the alerting and the
 * signal scout read.
 *
 * The same line carries the gaps further back: every paid charge since
 * `reconcileSince` with no record, that paid a Stripe invoice and is not one
 * of our own accounts (`internal-charge.ts`). Those are only reported, night
 * after night, until an admin's backfill (`ticketbai-backfill.ts`) invoices
 * them: issuing months of invoices is a decision, not a job's.
 */
export async function reconcileTicketbaiInvoices(stripe: Stripe, deps: SyncDeps = {}): Promise<ReconcileResult> {
  if (!ticketbaiEnabled(deps)) return { checked: 0, failed: 0, missing: [], uninvoiced: [], stale: [] };
  const now = deps.now?.() ?? new Date();
  const col = getAdminDb().collection(TICKETBAI_INVOICES);
  const waiting = await rowsWithOutcome(['waiting']);
  let failed = 0;
  const run = async (chargeId: string) => {
    try {
      await syncChargeInvoices(stripe, chargeId, deps);
    } catch (error) {
      // error-reporting: log-only — the failure is written on the charge's record and listed for the admin.
      log.warn('ticketbai sync failed', { scope: 'billing.ticketbai', chargeId, error: errorText(error) });
      failed++;
    }
  };
  for (const row of waiting) await run(row.id);

  const missing: string[] = [];
  const uninvoiced: string[] = [];
  const recent = Math.floor((now.getTime() - MISSING_LOOKBACK_DAYS * DAY_MS) / 1000);
  const since = Math.min(recent, Math.floor(reconcileSince().getTime() / 1000));
  const until = Math.floor((now.getTime() - MISSING_GRACE_MS) / 1000);
  for await (const charge of stripe.charges.list({ created: { gte: since, lte: until }, limit: 100, expand: ['data.customer'] })) {
    if (charge.status !== 'succeeded' || charge.amount <= 0 || !charge.paid) continue;
    if ((await col.doc(charge.id).get()).exists) continue;
    if (charge.created >= recent) {
      const before = failed;
      await run(charge.id);
      if ((await col.doc(charge.id).get()).exists || failed > before) missing.push(charge.id);
      continue;
    }
    try {
      if ((await isInternalCharge(stripe, charge)) || !(await stripeInvoiceIdForCharge(stripe, charge))) continue;
    } catch (error) {
      // error-reporting: log-only — a charge that could not be looked up is reported as a gap, and looked up again tomorrow.
      log.warn('ticketbai gap check failed', { scope: 'billing.ticketbai', chargeId: charge.id, error: errorText(error) });
    }
    uninvoiced.push(charge.id);
  }

  const notDone = await rowsWithOutcome(['failed', 'needs_attention', 'waiting']);
  const stale = notDone
    .filter((r) => r.outcome !== 'waiting' || (r.waitingSince && now.getTime() - Date.parse(r.waitingSince) > DAY_MS))
    .map((r) => r.id);
  if (stale.length > 0 || missing.length > 0 || uninvoiced.length > 0) {
    log.warn('ticketbai invoices need attention', {
      scope: 'billing.ticketbai',
      event: 'ticketbai_invoices_need_attention',
      not_accepted_charge_ids: stale.slice(0, 50),
      not_accepted_count: stale.length,
      missing_charge_ids: missing.slice(0, 50),
      missing_count: missing.length,
      uninvoiced_charge_ids: uninvoiced.slice(0, 50),
      uninvoiced_count: uninvoiced.length,
    });
  }
  return { checked: waiting.length, failed, missing, uninvoiced, stale };
}

/** The customer's own documents, for Settings · Invoices: accepted ones only, by the Stripe invoice they belong to. */
export interface CustomerTaxDocument {
  chargeId: string;
  /** `invoice`, or the refund id of a corrective. */
  doc: string;
  label: string;
  corrective: boolean;
  total: number;
}

export async function taxDocumentsForCustomer(customerId: string): Promise<Map<string, CustomerTaxDocument[]>> {
  const snap = await getAdminDb().collection(TICKETBAI_INVOICES).where('customerId', '==', customerId).get();
  const byInvoice = new Map<string, CustomerTaxDocument[]>();
  for (const d of snap.docs) {
    const record = d.data() as ChargeInvoiceRecord;
    if (record.foreignVatAsSpanish) continue;
    const docs: CustomerTaxDocument[] = [];
    const add = (doc: TaxDocument | null, key: string) => {
      if (!doc || !SENT_STATES.has(doc.status)) return;
      docs.push({ chargeId: d.id, doc: key, label: `${doc.series} ${doc.number}`, corrective: !!doc.corrects, total: doc.total });
    };
    add(record.invoice, 'invoice');
    for (const [refundId, doc] of Object.entries(record.correctives ?? {})) add(doc, refundId);
    if (docs.length > 0) byInvoice.set(record.stripeInvoiceId, [...(byInvoice.get(record.stripeInvoiceId) ?? []), ...docs]);
  }
  return byInvoice;
}

/** One document of a charge for its PDF, when it is the customer's and Batuz accepted it. */
export async function customerTaxDocument(
  customerId: string,
  chargeId: string,
  docKey: string
): Promise<{ record: ChargeInvoiceRecord; doc: TaxDocument } | null> {
  const record = await readRecord(getAdminDb().collection(TICKETBAI_INVOICES).doc(chargeId));
  if (!record || record.customerId !== customerId || record.foreignVatAsSpanish) return null;
  const doc = docKey === 'invoice' ? record.invoice : record.correctives?.[docKey];
  if (!doc || !SENT_STATES.has(doc.status)) return null;
  return { record, doc };
}

export { VerifactiError };
