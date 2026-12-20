import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { invoiceHeldChargeAsSpanishVat } from '@/lib/billing/invoicing/foreign-vat-as-spanish';
import { backfillTicketbaiInvoices } from '@/lib/billing/invoicing/ticketbai-backfill';
import {
  cancelChargeInvoice,
  syncChargeInvoices,
  ticketbaiInvoicesNeedingAction,
} from '@/lib/billing/invoicing/ticketbai-invoicing';

/**
 * The TicketBAI invoices that need an admin (`ADMIN_API_TOKEN` only).
 *
 * GET  → `{ rows }`, one per charge not done, each with its `outcome`:
 *      `failed` (a call to Verifacti failed, Batuz rejected a document or
 *      accepted it with errors, or a refund cannot be corrected),
 *      `needs_attention` (the code will not invoice it alone; `needsAttention`
 *      says why), or `waiting` (Batuz's answer, a corrective or an email is
 *      still due; `waitingSince` says since when).
 * POST `{ chargeId }` → runs that charge again: the invoice (a
 *      `needs_attention` one planned again from Stripe), Batuz's answers, the
 *      missing correctives and emails. Safe to repeat: nothing is issued twice
 *      and no number is spent twice.
 *      `{ chargeId, resendRejected: true }` → also sends again, under the same
 *      number, each document Batuz rejected (fix its cause in Stripe first).
 *      `{ chargeId, cancel: true }` → cancels (anulación) an accepted invoice
 *      issued in error. Never for a refund: that is a corrective.
 *      `{ chargeId, asSpanishVat: true }` → invoices a charge held as
 *      `other_eu_vat` (Stripe charged another EU country's VAT) with Spanish
 *      VAT on the same total (`foreign-vat-as-spanish.ts`): each taxed line's
 *      base and VAT are worked back from its amount with tax, so the invoice
 *      is what was charged, in euros, to the cent. The buyer is never emailed
 *      it. With `dryRun: true` it answers the invoice it would issue (`type`,
 *      `series`, `lines`, `total`, `note`) and writes nothing. Any other
 *      charge is refused with a 400: `not_on_admin_list`, `not_other_eu_vat`,
 *      or `still_needs_attention` with the `reason`. Safe to repeat: a second
 *      run issues nothing again. Without `asSpanishVat` such a charge stays held.
 *      `{ all: true }` → runs every failed or waiting charge.
 *      `{ backfill: { from, to?, dryRun?, limit? } }` → the paid charges made
 *      from `from` to `to` (`YYYY-MM-DD` UTC days, both included, or ISO
 *      times; `to` defaults to an hour ago) that have no invoice
 *      (`ticketbai-backfill.ts`). A dry run unless `dryRun` is exactly
 *      `false`: it writes nothing and answers, per charge, `invoice`,
 *      `needs_attention` or `skip` with the reason. A run invoices at most
 *      `limit` charges (20 unless given) and answers `summary.remaining`;
 *      repeat it until that is 0.
 */

export const dynamic = 'force-dynamic';

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
const CHARGE_ID = /^(ch|py)_[A-Za-z0-9]+$/;

function stripeClient(): Stripe | null {
  const key = stripeSecretKey();
  return key ? new Stripe(key, { apiVersion: '2026-11-18.endive' }) : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day or an ISO time as a date; a day is its first instant, or its last for the end of a range. */
function instant(value: unknown, endOfDay: boolean): Date | null {
  if (typeof value !== 'string') return null;
  const date = new Date(DAY.test(value) ? `${value}T${endOfDay ? '23:59:59' : '00:00:00'}Z` : value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function backfillRange(input: unknown): { from: Date; to?: Date; dryRun: boolean; limit?: number } | null {
  if (!input || typeof input !== 'object') return null;
  const { from, to, dryRun, limit } = input as Record<string, unknown>;
  const start = instant(from, false);
  const end = to === undefined ? undefined : instant(to, true);
  if (!start || end === null || (end && end < start)) return null;
  return { from: start, to: end, dryRun: dryRun !== false, limit: typeof limit === 'number' && Number.isFinite(limit) ? limit : undefined };
}

export async function GET(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  try {
    return NextResponse.json({ rows: await ticketbaiInvoicesNeedingAction() });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.ticketbai_invoices.list', { body: { error: 'list_failed' } });
  }
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as Record<string, unknown> | null;

  if (body?.cancel === true) {
    if (typeof body.chargeId !== 'string' || !CHARGE_ID.test(body.chargeId)) {
      return NextResponse.json({ error: 'chargeId_required' }, { status: 400 });
    }
    try {
      return NextResponse.json(await cancelChargeInvoice(body.chargeId));
    } catch (error) {
      return serverErrorResponse(error, 'api.admin.ticketbai_invoices.cancel', { body: { error: 'cancel_failed' } });
    }
  }

  const stripe = stripeClient();
  if (!stripe) return NextResponse.json({ error: 'stripe_not_configured' }, { status: 503 });

  if (body?.backfill !== undefined) {
    const range = backfillRange(body.backfill);
    if (!range) return NextResponse.json({ error: 'backfill_from_required' }, { status: 400 });
    try {
      const result = await backfillTicketbaiInvoices(stripe, range);
      return NextResponse.json(result, { status: 'error' in result ? 503 : 200 });
    } catch (error) {
      return serverErrorResponse(error, 'api.admin.ticketbai_invoices.backfill', { body: { error: 'backfill_failed' } });
    }
  }

  if (body?.asSpanishVat === true) {
    if (typeof body.chargeId !== 'string' || !CHARGE_ID.test(body.chargeId)) {
      return NextResponse.json({ error: 'chargeId_required' }, { status: 400 });
    }
    try {
      const result = await invoiceHeldChargeAsSpanishVat(stripe, body.chargeId, { dryRun: body.dryRun === true });
      if ('error' in result) return NextResponse.json(result, { status: 503 });
      if ('refused' in result) {
        const { refused, ...why } = result;
        return NextResponse.json({ error: refused, ...why }, { status: 400 });
      }
      return NextResponse.json(result);
    } catch (error) {
      return serverErrorResponse(error, 'api.admin.ticketbai_invoices.as_spanish_vat', {
        body: { error: 'as_spanish_vat_failed', message: (error instanceof Error ? error.message : String(error)).slice(0, 500) },
      });
    }
  }

  let chargeIds: string[];
  if (body?.all === true) {
    const rows = await ticketbaiInvoicesNeedingAction().catch(
      // error-reporting: log-only — answered as list_failed below.
      () => null
    );
    if (!rows) return NextResponse.json({ error: 'list_failed' }, { status: 500 });
    chargeIds = rows.filter((r) => r.outcome !== 'needs_attention').map((r) => r.id);
  } else if (typeof body?.chargeId === 'string' && CHARGE_ID.test(body.chargeId)) {
    chargeIds = [body.chargeId];
  } else {
    return NextResponse.json({ error: 'chargeId_or_all_required' }, { status: 400 });
  }

  const results: Array<{ chargeId: string; outcome?: unknown; error?: string }> = [];
  for (const chargeId of chargeIds) {
    try {
      results.push({ chargeId, outcome: await syncChargeInvoices(stripe, chargeId, {}, { resendRejected: body?.resendRejected === true }) });
    } catch (error) {
      // error-reporting: log-only — the failure is on the charge's record and in this answer.
      results.push({ chargeId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return NextResponse.json({ results });
}
