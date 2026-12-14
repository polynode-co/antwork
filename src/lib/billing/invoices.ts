import Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { retryStripeCall } from '@/lib/stripe-retry';
import { stripeSecretKey } from './billing-off';
import { taxDocumentsForCustomer, ticketbaiCustomerDocuments, type CustomerTaxDocument } from './invoicing/ticketbai-invoicing';

/**
 * The account's Stripe invoices, for Settings · Invoices (#3321): every
 * invoice on the signed-in user's own `stripeCustomerId`, subscription and
 * one-off alike (X credits), newest first, a page at a time.
 *
 * The customer id is read from the user document, never taken from the
 * request: a cursor from someone else's list still lists only this
 * customer's invoices, because `customer` filters the list.
 *
 * Drafts are left out: the customer has not been sent them and they have no
 * PDF. Read-only; nothing here moves money.
 */

export const DEFAULT_INVOICE_PAGE = 20;
export const MAX_INVOICE_PAGE = 50;

export interface InvoiceRow {
  id: string;
  /** "A1B2C3-0001"; null only before finalisation, which drafts are, and they are left out. */
  number: string | null;
  /** ISO date the invoice took effect (else when it was created). */
  date: string;
  /** What it was for: the first line's description (the plan, or the X credit pack). */
  description: string | null;
  /** Minor units, tax included. */
  total: number;
  currency: string;
  status: 'open' | 'paid' | 'uncollectible' | 'void';
  pdfUrl: string | null;
  hostedUrl: string | null;
  /**
   * The TicketBAI invoice of the charge that paid it, and the corrective of
   * each refund, once Batuz accepted them (`billing/invoicing`): their PDFs
   * come from `/api/billing/invoices/{chargeId}/pdf?doc=…`. Only where
   * `TICKETBAI_CUSTOMER_DOCUMENTS=on` (`ticketbaiCustomerDocuments`); elsewhere
   * customers see Stripe's invoices only.
   */
  taxDocuments?: TaxDocumentLink[];
}

export interface TaxDocumentLink {
  chargeId: string;
  /** `invoice`, or the refund id of a corrective. */
  doc: string;
  /** "F 2026-000001". */
  label: string;
  corrective: boolean;
}

export interface InvoicePage {
  invoices: InvoiceRow[];
  hasMore: boolean;
  /** The `starting_after` for the next page, when there is one. */
  nextCursor: string | null;
}

const EMPTY: InvoicePage = { invoices: [], hasMore: false, nextCursor: null };
const SHOWN = new Set(['open', 'paid', 'uncollectible', 'void']);
/** Stripe invoice ids: `in_` and letters or digits. Anything else is not a cursor. */
const CURSOR = /^in_[A-Za-z0-9]+$/;

export function isInvoiceCursor(value: unknown): value is string {
  return typeof value === 'string' && CURSOR.test(value);
}

export function clampInvoicePage(raw: unknown): number {
  const n = typeof raw === 'string' ? Number.parseInt(raw, 10) : typeof raw === 'number' ? raw : NaN;
  if (!Number.isFinite(n)) return DEFAULT_INVOICE_PAGE;
  return Math.min(MAX_INVOICE_PAGE, Math.max(1, Math.floor(n)));
}

export function toInvoiceRow(invoice: Stripe.Invoice): InvoiceRow | null {
  if (!invoice.id || !SHOWN.has(invoice.status ?? '')) return null;
  const seconds = invoice.effective_at ?? invoice.created;
  return {
    id: invoice.id,
    number: invoice.number ?? null,
    date: new Date(seconds * 1000).toISOString(),
    description: invoice.lines?.data?.[0]?.description || invoice.description || null,
    total: invoice.total,
    currency: invoice.currency,
    status: invoice.status as InvoiceRow['status'],
    pdfUrl: invoice.invoice_pdf ?? null,
    hostedUrl: invoice.hosted_invoice_url ?? null,
  };
}

function stripeClient(): Stripe {
  const secretKey = stripeSecretKey();
  if (!secretKey) throw new Error('Stripe configuration missing');
  return new Stripe(secretKey, { apiVersion: '2026-11-18.endive' });
}

/** The user's own Stripe customer, or null when they have never been one. */
export async function stripeCustomerOf(userId: string): Promise<string | null> {
  const doc = await getAdminDb().collection('users').doc(userId).get();
  const id = doc.data()?.stripeCustomerId;
  return typeof id === 'string' && id.startsWith('cus_') ? id : null;
}

/**
 * One page of the user's invoices. No Stripe customer: an empty page, and
 * Stripe is not called.
 */
export async function listInvoicesForUser(
  userId: string,
  opts: { limit?: number; startingAfter?: string | null } = {}
): Promise<InvoicePage> {
  const customer = await stripeCustomerOf(userId);
  if (!customer) return EMPTY;
  const limit = clampInvoicePage(opts.limit);
  const params: Stripe.InvoiceListParams = { customer, limit };
  if (isInvoiceCursor(opts.startingAfter)) params.starting_after = opts.startingAfter;
  const stripe = stripeClient();
  let list: Stripe.ApiList<Stripe.Invoice>;
  try {
    list = await retryStripeCall(() => stripe.invoices.list(params));
  } catch (error) {
    // A customer deleted in Stripe has no invoices to show. Read by `code`,
    // not `instanceof`: Stripe's error classes can differ across Next chunks.
    if ((error as { code?: unknown })?.code === 'resource_missing') return EMPTY;
    throw error;
  }
  const last = list.data[list.data.length - 1];
  // Customers see Stripe's invoices only; the TicketBAI ones are listed where the switch is on (dev).
  let taxDocs = new Map<string, CustomerTaxDocument[]>();
  if (ticketbaiCustomerDocuments()) {
    taxDocs = await taxDocumentsForCustomer(customer).catch((error) => {
      // error-reporting: log-only — the Stripe invoices still list; their TicketBAI PDFs show on the next load.
      console.warn('[Invoices] TicketBAI documents could not be read', error instanceof Error ? error.message : String(error));
      return new Map<string, CustomerTaxDocument[]>();
    });
  }
  return {
    invoices: list.data
      .map(toInvoiceRow)
      .filter((row): row is InvoiceRow => row !== null)
      .map((row) => {
        const docs = taxDocs.get(row.id);
        return docs ? { ...row, taxDocuments: docs.map(({ chargeId, doc, label, corrective }) => ({ chargeId, doc, label, corrective })) } : row;
      }),
    hasMore: list.has_more,
    // The cursor is the last invoice Stripe returned, a draft included, so a
    // page that was all drafts still moves on.
    nextCursor: list.has_more && last?.id ? last.id : null,
  };
}
