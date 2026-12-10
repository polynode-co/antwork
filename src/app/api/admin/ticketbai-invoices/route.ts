import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { stripeSecretKey } from '@/lib/billing/billing-off';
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
 *      `{ all: true }` → runs every failed or waiting charge.
 */

export const dynamic = 'force-dynamic';

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });
const CHARGE_ID = /^(ch|py)_[A-Za-z0-9]+$/;

function stripeClient(): Stripe | null {
  const key = stripeSecretKey();
  return key ? new Stripe(key, { apiVersion: '2026-11-18.endive' }) : null;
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
