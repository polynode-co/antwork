import type Stripe from 'stripe';
import { getAdminDb } from '@/lib/firebase-admin';
import { isInternalCharge } from './internal-charge';
import { invoiceTotals, planInvoice, type InvoiceType, type NeedsAttentionReason } from './invoice-plan';
import {
  readChargeFacts,
  stripeInvoiceIdForCharge,
  syncChargeInvoices,
  ticketbaiEnabled,
  TICKETBAI_INVOICES,
  type ChargeInvoiceRecord,
  type ChargeOutcome,
  type SyncDeps,
} from './ticketbai-invoicing';

/**
 * The TicketBAI invoices of paid charges that never got one: charges from
 * before invoicing was switched on, or that a lost webhook and the reconcile's
 * few days both missed. An admin's deliberate run (`POST
 * /api/admin/ticketbai-invoices` with `backfill`), never a job.
 *
 * For each succeeded charge of the range, oldest first (so the numbers follow
 * the charges):
 *
 * - a charge with a record in `ticketbai_invoices` is skipped: invoiced
 *   already, or on the admin list (failed, waiting, or waiting for an admin),
 *   where the route's `chargeId` and `all` run it again. That makes a run
 *   safe to repeat;
 * - a charge of one of our own accounts (`internal-charge.ts`) is skipped;
 * - a charge that paid no Stripe invoice is skipped, as the webhook skips it;
 * - the rest is invoiced by `syncChargeInvoices`, the webhook's own path:
 *   issued today with the charge's day as the operation date, in euros at the
 *   charge's own rate, and never emailed to the buyer, whatever
 *   `TICKETBAI_CUSTOMER_DOCUMENTS` says.
 *
 * A dry run writes nothing and calls neither Verifacti nor any Stripe write:
 * it answers what a run would do with each charge, with the invoice planned
 * from Stripe (its type and its total in euros).
 */

export type BackfillSkipReason = 'already_invoiced' | 'on_admin_list' | 'internal_account' | 'no_stripe_invoice';

export interface BackfillRow {
  chargeId: string;
  /** When the charge was made, ISO. */
  created: string;
  /** The charge, minor units of `currency`. */
  amount: number;
  currency: string;
  /** `needs_attention`: the code will not invoice it alone; a run leaves it on the admin list, with no number spent. */
  action: 'invoice' | 'needs_attention' | 'skip';
  reason?: BackfillSkipReason | NeedsAttentionReason;
  /** The planned invoice (a dry run): its type and total in euros, tax included. */
  invoiceType?: InvoiceType;
  eur?: number;
  /** What a run did with it: how the charge stands after, or the error. */
  outcome?: ChargeOutcome | 'skipped';
  error?: string;
  /** Left for the next run by `limit`, or because the run stopped. */
  deferred?: boolean;
}

export interface BackfillOptions {
  from: Date;
  /** Defaults to an hour ago: a younger charge is still in its own webhook's hands. */
  to?: Date;
  dryRun: boolean;
  /** The most charges one run sends to Verifacti. */
  limit?: number;
}

export interface BackfillResult {
  dryRun: boolean;
  from: string;
  to: string;
  rows: BackfillRow[];
  summary: {
    charges: number;
    toInvoice: number;
    needsAttention: number;
    internal: number;
    alreadyInvoiced: number;
    onAdminList: number;
    noStripeInvoice: number;
    /** Euros, tax included, of the invoices a dry run planned. */
    eurTotal: number;
    /** A run's: sent to Verifacti, failed, and left for the next run. */
    invoiced: number;
    failed: number;
    remaining: number;
  };
  /** Why a run stopped before the end of the list. */
  stopped?: 'consecutive_failures';
}

export const BACKFILL_DEFAULT_LIMIT = 20;
export const BACKFILL_MAX_LIMIT = 100;
const GRACE_MS = 60 * 60 * 1000;
/** A run stops after this many failures in a row: Verifacti or Stripe is down, and each further try would only fail too. */
const MAX_CONSECUTIVE_FAILURES = 3;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

/** What the backfill does with a paid charge. Reads only. */
export async function classifyCharge(
  stripe: Stripe,
  charge: Stripe.Charge
): Promise<{ action: 'skip'; reason: BackfillSkipReason } | { action: 'invoice'; stripeInvoiceId: string }> {
  const snap = await getAdminDb().collection(TICKETBAI_INVOICES).doc(charge.id).get();
  if (snap.exists) return { action: 'skip', reason: (snap.data() as ChargeInvoiceRecord).outcome === 'done' ? 'already_invoiced' : 'on_admin_list' };
  if (await isInternalCharge(stripe, charge)) return { action: 'skip', reason: 'internal_account' };
  const stripeInvoiceId = await stripeInvoiceIdForCharge(stripe, charge);
  if (!stripeInvoiceId) return { action: 'skip', reason: 'no_stripe_invoice' };
  return { action: 'invoice', stripeInvoiceId };
}

export async function backfillTicketbaiInvoices(stripe: Stripe, options: BackfillOptions, deps: SyncDeps = {}): Promise<BackfillResult | { error: 'not_configured' }> {
  if (!options.dryRun && !ticketbaiEnabled(deps)) return { error: 'not_configured' };
  const now = deps.now?.() ?? new Date();
  const to = options.to ?? new Date(now.getTime() - GRACE_MS);
  const limit = Math.min(Math.max(1, Math.floor(options.limit ?? BACKFILL_DEFAULT_LIMIT)), BACKFILL_MAX_LIMIT);

  const charges: Stripe.Charge[] = [];
  const created = { gte: Math.floor(options.from.getTime() / 1000), lte: Math.floor(to.getTime() / 1000) };
  for await (const charge of stripe.charges.list({ created, limit: 100, expand: ['data.customer'] })) {
    if (charge.status === 'succeeded' && charge.paid && charge.amount > 0) charges.push(charge);
  }
  charges.sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));

  const rows: BackfillRow[] = [];
  let sent = 0;
  let failuresInARow = 0;
  let stopped: BackfillResult['stopped'];
  for (const charge of charges) {
    const row: BackfillRow = {
      chargeId: charge.id,
      created: new Date(charge.created * 1000).toISOString(),
      amount: charge.amount,
      currency: charge.currency,
      action: 'invoice',
    };
    rows.push(row);
    try {
      const decision = await classifyCharge(stripe, charge);
      if (decision.action === 'skip') {
        row.action = 'skip';
        row.reason = decision.reason;
        continue;
      }
      if (options.dryRun) {
        const plan = planInvoice(await readChargeFacts(stripe, charge, decision.stripeInvoiceId, deps.ecb));
        if (plan.kind === 'needs_attention') {
          row.action = 'needs_attention';
          row.reason = plan.reason;
        } else {
          row.invoiceType = plan.type;
          row.eur = invoiceTotals(plan.lines).total;
        }
        continue;
      }
      if (stopped || sent >= limit) {
        row.deferred = true;
        continue;
      }
      sent++;
      const result = await syncChargeInvoices(stripe, charge.id, { ...deps, customerDocuments: false });
      row.outcome = 'outcome' in result ? result.outcome : 'skipped';
      if (row.outcome === 'needs_attention') row.action = 'needs_attention';
      failuresInARow = 0;
    } catch (error) {
      // error-reporting: log-only — the failure is on the charge's record (the admin list) and in this answer.
      row.error = errorText(error);
      if (!options.dryRun && ++failuresInARow >= MAX_CONSECUTIVE_FAILURES) stopped = 'consecutive_failures';
    }
  }

  const count = (pred: (r: BackfillRow) => boolean) => rows.filter(pred).length;
  return {
    dryRun: options.dryRun,
    from: options.from.toISOString(),
    to: to.toISOString(),
    rows,
    summary: {
      charges: rows.length,
      toInvoice: count((r) => r.action === 'invoice'),
      needsAttention: count((r) => r.action === 'needs_attention'),
      internal: count((r) => r.reason === 'internal_account'),
      alreadyInvoiced: count((r) => r.reason === 'already_invoiced'),
      onAdminList: count((r) => r.reason === 'on_admin_list'),
      noStripeInvoice: count((r) => r.reason === 'no_stripe_invoice'),
      eurTotal: Math.round(rows.reduce((sum, r) => sum + (r.eur ?? 0), 0) * 100) / 100,
      invoiced: count((r) => !!r.outcome && r.outcome !== 'skipped' && r.outcome !== 'needs_attention'),
      failed: count((r) => !!r.error),
      remaining: count((r) => !!r.deferred),
    },
    ...(stopped ? { stopped } : {}),
  };
}
