import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { partnerDashboard } from '@/lib/partners/payouts';

/**
 * GET /api/user/partner → the partner page's figures (#3401), for a partner only.
 *
 * `{ link, code, clicks, signups, payingCustomers, totals: [{ currency,
 * earned, pending, payable, paid }] }`, amounts in minor units. Counts only:
 * no customer is named. Any other account gets 404 `not_partner`.
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const dashboard = await partnerDashboard(userId);
    if (!dashboard) return NextResponse.json({ error: 'not_partner' }, { status: 404 });
    const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
    const { slug, ...figures } = dashboard;
    return NextResponse.json({ link: `${base}/?via=${slug}`, code: slug, ...figures });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.partner', {
      distinctId: userId,
      body: { error: 'Failed to read the partner figures' },
    });
  }
}
