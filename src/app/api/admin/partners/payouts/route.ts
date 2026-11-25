import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { markPartnerPaid, payableBalances, payableCsv } from '@/lib/partners/payouts';
import { normalizePartnerSlug } from '@/lib/partners/partner-code';

/**
 * The partner payout report and its "mark paid" (#3401), `ADMIN_API_TOKEN` only.
 * No money moves here: the payout is made by hand, outside the app.
 *
 * GET  → CSV of every partner's payable balance per currency (amounts in
 *        minor units and in major), `?format=json` for JSON.
 * POST `{ slug, currency, amount, reference, paidOn }` → records the payout
 *        (`partner_payouts`) and marks the entries it covered `paid`. `amount`
 *        (minor units) must equal the payable balance, so the record and the
 *        transfer agree: 409 `amount_mismatch` names the balance otherwise.
 */

export const dynamic = 'force-dynamic';

const unauthorized = () => NextResponse.json({ error: 'unauthorized' }, { status: 401 });

export async function GET(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  try {
    const rows = await payableBalances();
    if (request.nextUrl.searchParams.get('format') === 'json') return NextResponse.json({ rows });
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(payableCsv(rows), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="partner-payouts-${day}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.partners.payouts', { body: { error: 'report_failed' } });
  }
}

export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return unauthorized();
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as Record<string, unknown> | null;
  const slug = normalizePartnerSlug(body?.slug);
  const currency = typeof body?.currency === 'string' ? body.currency.trim().toLowerCase() : '';
  const amount = body?.amount;
  const reference = typeof body?.reference === 'string' ? body.reference.trim().slice(0, 200) : '';
  const paidOn = typeof body?.paidOn === 'string' ? body.paidOn.trim() : '';
  if (
    !slug ||
    !/^[a-z]{3}$/.test(currency) ||
    typeof amount !== 'number' ||
    !Number.isInteger(amount) ||
    amount <= 0 ||
    !reference ||
    !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) ||
    Number.isNaN(Date.parse(paidOn))
  ) {
    return NextResponse.json(
      { error: 'invalid_fields', expected: '{ slug, currency, amount (minor units), reference, paidOn (YYYY-MM-DD) }' },
      { status: 400 }
    );
  }
  try {
    const result = await markPartnerPaid({ slug, currency, amount, reference, paidOn });
    if (!result.ok) {
      const status = result.reason === 'no_partner' ? 404 : 409;
      return NextResponse.json({ error: result.reason, ...('payable' in result ? { payable: result.payable } : {}) }, { status });
    }
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.partners.mark_paid', { body: { error: 'mark_paid_failed' } });
  }
}
