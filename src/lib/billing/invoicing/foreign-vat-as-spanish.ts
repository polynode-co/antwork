import type Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { invoiceTotals, planInvoice, type InvoiceLine, type InvoiceType, type NeedsAttentionReason } from './invoice-plan';
import {
  readChargeFacts,
  seriesFor,
  syncChargeInvoices,
  TICKETBAI_INVOICES,
  type ChargeInvoiceRecord,
  type ChargeOutcome,
  type DocumentStatus,
  type SyncDeps,
} from './ticketbai-invoicing';
import { verifactiConfig } from './verifacti';

/**
 * A charge held because Stripe charged another EU country's VAT
 * (`other_eu_vat`), invoiced with Spanish VAT on the same total. An admin's
 * deliberate act, one charge at a time (`POST /api/admin/ticketbai-invoices`
 * with `asSpanishVat`), never a job: without it such a charge stays held.
 *
 * The invoice is planned from Stripe as any other, except that each line
 * taxed by the other country becomes a line at the Spanish general rate on the
 * same gross (`invoice-plan.ts`, `foreignEuVatAsSpanish`): base and VAT are
 * worked back from what the line cost with its tax, credit lines included, so
 * the total is the charge in euros to the cent. Nothing is refunded and
 * nothing more is charged.
 *
 * - Only a charge on the admin list held for that reason, and still planned
 *   that way from Stripe today. Anything else is refused and nothing is written.
 * - A dry run answers the invoice it would issue. It writes nothing, spends no
 *   number and does not call Verifacti.
 * - A run goes through `syncChargeInvoices`, so the number, the idempotency
 *   key and the retries are the ones every charge has: a second run issues
 *   nothing again, it only carries the same invoice on.
 * - The buyer is never sent the document: the record carries
 *   `foreignVatAsSpanish`, which marks each of its documents `emailSkipped`
 *   whatever `TICKETBAI_CUSTOMER_DOCUMENTS` says, now and on every later run.
 */

export interface PlannedLine {
  description: string;
  /** Euros, before tax. */
  base: number;
  tax: number;
  percentage: number;
  total: number;
}

export interface PlannedInvoice {
  type: InvoiceType;
  series: string;
  /** The number, once one is reserved; a dry run has none. */
  number: string | null;
  lines: PlannedLine[];
  /** Euros, tax included. */
  total: number;
  note: string | null;
  status: DocumentStatus | null;
  emailSkipped: boolean;
}

export type SpanishVatRefusal =
  /** No record of the charge: it is not on the admin list. */
  | 'not_on_admin_list'
  /** The charge is not held for another EU country's VAT, or is invoiced already. */
  | 'not_other_eu_vat'
  /** With Spanish VAT it is still a charge the code will not invoice alone; `reason` says why. */
  | 'still_needs_attention';

export type SpanishVatResult =
  | { error: 'not_configured' }
  | { refused: SpanishVatRefusal; reason?: NeedsAttentionReason; detail: string }
  | { chargeId: string; dryRun: true; invoice: PlannedInvoice }
  | { chargeId: string; dryRun: false; outcome: ChargeOutcome | 'skipped'; sent: number; invoice: PlannedInvoice | null };

const planned = (doc: {
  type: InvoiceType;
  series: string;
  number?: string;
  lines: InvoiceLine[];
  note: string | null;
  status?: DocumentStatus;
  emailSkipped?: boolean;
}): PlannedInvoice => {
  const totals = invoiceTotals(doc.lines);
  return {
    type: doc.type,
    series: doc.series,
    number: doc.number ?? null,
    lines: totals.lines.map((l) => ({ description: l.description, base: l.base, tax: l.tax, percentage: l.percentage, total: l.total })),
    total: totals.total,
    note: doc.note,
    status: doc.status ?? null,
    emailSkipped: doc.emailSkipped === true,
  };
};

export async function invoiceHeldChargeAsSpanishVat(
  stripe: Stripe,
  chargeId: string,
  options: { dryRun: boolean },
  deps: SyncDeps = {}
): Promise<SpanishVatResult> {
  const seriesPrefix = deps.provider?.seriesPrefix ?? verifactiConfig()?.seriesPrefix;
  if (seriesPrefix === undefined) return { error: 'not_configured' };

  const ref = getAdminDb().collection(TICKETBAI_INVOICES).doc(chargeId);
  const read = async () => {
    const snap = await ref.get();
    return snap.exists ? (snap.data() as ChargeInvoiceRecord) : null;
  };
  const record = await read();
  if (!record) return { refused: 'not_on_admin_list', detail: 'The charge has no record on the admin list' };

  const run = async (): Promise<SpanishVatResult> => {
    const result = await syncChargeInvoices(stripe, chargeId, deps, { foreignEuVatAsSpanish: true });
    const invoice = (await read())?.invoice ?? null;
    return {
      chargeId,
      dryRun: false,
      outcome: 'outcome' in result ? result.outcome : 'skipped',
      sent: 'sent' in result ? result.sent : 0,
      invoice: invoice ? planned(invoice) : null,
    };
  };

  // Issued this way already: a dry run shows it, a run only carries it on (Batuz's answer, a corrective).
  if (record.invoice && record.foreignVatAsSpanish) {
    return options.dryRun ? { chargeId, dryRun: true, invoice: planned(record.invoice) } : run();
  }
  if (record.invoice) return { refused: 'not_other_eu_vat', detail: 'The charge is invoiced already' };
  if (record.needsAttention?.reason !== 'other_eu_vat' && !record.foreignVatAsSpanish) {
    return {
      refused: 'not_other_eu_vat',
      detail: record.needsAttention ? `The charge is held as ${record.needsAttention.reason}` : 'The charge is not held',
    };
  }

  // The record says what Stripe said when it was written: plan it again, as a run will.
  const charge = await stripe.charges.retrieve(chargeId);
  const facts = await readChargeFacts(stripe, charge, record.stripeInvoiceId, deps.ecb);
  if (record.rate) facts.rate = record.rate;
  const held = planInvoice(facts);
  if (held.kind !== 'needs_attention' || held.reason !== 'other_eu_vat') {
    return {
      refused: 'not_other_eu_vat',
      detail: held.kind === 'issue' ? 'Stripe no longer shows the VAT of another EU country on the charge' : `The charge is now held as ${held.reason}`,
    };
  }
  const plan = planInvoice(facts, { foreignEuVatAsSpanish: true });
  if (plan.kind === 'needs_attention') return { refused: 'still_needs_attention', reason: plan.reason, detail: plan.detail };

  if (options.dryRun) {
    return {
      chargeId,
      dryRun: true,
      invoice: planned({ type: plan.type, series: seriesFor(seriesPrefix, plan.type, false), lines: plan.lines, note: plan.note }),
    };
  }
  return run();
}
