import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { stripeSecretKey } from '@/lib/billing/billing-off';
import { beelInvoicesNeedingAction, syncChargeInvoices } from '@/lib/billing/beel/beel-invoicing';

/**
 * The BeeL. invoices that need an admin (`ADMIN_API_TOKEN` only): charges
 * whose invoice or refund corrective failed, and charges the code will not
 * invoice on its own (`needs_attention`, with the reason).
 *
 * GET  → `{ rows }`, one per charge, each with its `outcome`: `failed` (the
 *      invoice or a corrective failed in BeeL., or its tax system such as
 *      TicketBAI rejected it), `needs_attention`, or `waiting` (an answer from
 *      the tax system, or a corrective waiting for it, is still due).
 * POST `{ chargeId }` → runs that charge again (invoice, then any missing
 *      correctives), a `needs_attention` one read again from Stripe;
 *      `{ all: true }` runs every failed or pending one. Safe to repeat:
 *      nothing is issued twice.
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
    return NextResponse.json({ rows: await beelInvoicesNeedingAction() });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.beel_invoices.list', { body: { error: 'list_failed' } });
  }
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as Record<string, unknown> | null;
  const stripe = stripeClient();
  if (!stripe) return NextResponse.json({ error: 'stripe_not_configured' }, { status: 503 });

  let chargeIds: string[];
  if (body?.all === true) {
    const rows = await beelInvoicesNeedingAction().catch(
      // error-reporting: log-only — answered as list_failed below.
      () => null
    );
    if (!rows) return NextResponse.json({ error: 'list_failed' }, { status: 500 });
    chargeIds = rows.filter((r) => r.status !== 'needs_attention').map((r) => r.id);
  } else if (typeof body?.chargeId === 'string' && CHARGE_ID.test(body.chargeId)) {
    chargeIds = [body.chargeId];
  } else {
    return NextResponse.json({ error: 'chargeId_or_all_required' }, { status: 400 });
  }

  const results: Array<{ chargeId: string; outcome?: unknown; error?: string }> = [];
  for (const chargeId of chargeIds) {
    try {
      results.push({ chargeId, outcome: await syncChargeInvoices(stripe, chargeId) });
    } catch (error) {
      // error-reporting: log-only — the failure is on the charge's record and in this answer.
      results.push({ chargeId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return NextResponse.json({ results });
}
