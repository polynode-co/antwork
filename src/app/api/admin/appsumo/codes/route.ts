import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { createAppsumoCodes } from '@/lib/billing/appsumo';
import { MAX_CODES_PER_REQUEST } from '@/lib/billing/appsumo-codes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST `{ count, batch? }`, `ADMIN_API_TOKEN` only: make `count` AppSumo codes
 * (1 to 10,000) and answer `{ batch, codes }`. Only the codes' hashes are
 * stored, so this answer is the one copy: `scripts/appsumo-codes.mjs` writes
 * it to a CSV outside the repository for AppSumo. Works whether or not
 * redemption is on, so codes can be uploaded before the launch.
 */
export async function POST(request: NextRequest) {
  if (!verifyAdminToken(request)) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  const body = (await request.json().catch(
    // error-reporting: log-only — the admin's own malformed request.
    () => null
  )) as { count?: unknown; batch?: unknown } | null;
  const count = Number(body?.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_CODES_PER_REQUEST) {
    return NextResponse.json({ error: `count must be a whole number from 1 to ${MAX_CODES_PER_REQUEST}` }, { status: 400 });
  }
  try {
    const nowMs = Date.now();
    const codes = await createAppsumoCodes(count, body?.batch, nowMs);
    const batch =
      typeof body?.batch === 'string' && body.batch.trim()
        ? body.batch.trim().replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 40)
        : `batch-${new Date(nowMs).toISOString().slice(0, 10)}`;
    return NextResponse.json({ batch, codes });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.appsumo.codes', { body: { error: 'codes_failed' } });
  }
}
