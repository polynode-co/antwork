import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { billingOffNotFound } from '@/lib/billing/billing-off-route';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { listInvoicesForUser } from '@/lib/billing/invoices';

export const dynamic = 'force-dynamic';

/**
 * GET: one page of the signed-in user's Stripe invoices, newest first
 * (Settings · Invoices, #3321). `?limit=` (1-50, default 20) and
 * `?starting_after=<invoice id>` page through them. The customer is the
 * caller's own, read from their user document; nothing in the request names
 * it. Answers `{ invoices, hasMore, nextCursor }`, empty with no Stripe call
 * when the user has never had a Stripe customer.
 */
export async function GET(request: NextRequest) {
  const off = billingOffNotFound();
  if (off) return off;
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const params = request.nextUrl.searchParams;
    const page = await listInvoicesForUser(userId, {
      limit: params.get('limit') ? Number(params.get('limit')) : undefined,
      startingAfter: params.get('starting_after'),
    });
    return NextResponse.json(page);
  } catch (error) {
    return serverErrorResponse(error, 'api.billing.invoices', {
      distinctId: userId,
      body: { error: 'Failed to load invoices' },
    });
  }
}
