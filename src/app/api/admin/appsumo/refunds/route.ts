import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { refundAppsumoCodes } from '@/lib/billing/appsumo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Most codes in one request; `scripts/appsumo-refunds.mjs` sends a longer list in parts. */
const MAX_CODES = 1000;

/**
 * POST `{ codes: string[] }`, `ADMIN_API_TOKEN` only: take back the codes
 * AppSumo refunded (its deleted codes). Each redeemed one drops its account
 * one tier, or to Free from the last, keeping the account's data. Answers
 * `{ results: [{ code, outcome, userId?, plan? }], summary: { <outcome>: n } }`.
 * Safe to send the same list again: a code already taken back answers
 * `already_refunded`.
 */
export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as { codes?: unknown } | null;
  if (!Array.isArray(body?.codes) || body.codes.length > MAX_CODES) {
    return NextResponse.json({ error: `codes must be a list of at most ${MAX_CODES}` }, { status: 400 });
  }
  try {
    const results = await refundAppsumoCodes(body.codes);
    const summary: Record<string, number> = {};
    for (const r of results) summary[r.outcome] = (summary[r.outcome] ?? 0) + 1;
    return NextResponse.json({ results, summary });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.appsumo.refunds', { body: { error: 'refunds_failed' } });
  }
}
