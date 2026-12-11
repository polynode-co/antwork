import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { rateLimit } from '@/lib/rate-limit';
import { AppsumoRedeemError, redeemAppsumoCode } from '@/lib/billing/appsumo';
import { appsumoRedemptionEnabled } from '@/lib/billing/appsumo-codes';
import { PLANS, publicPlanId } from '@/lib/billing/entitlements';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * POST `{ code }`, signed in: redeem an AppSumo code for this account
 * (#2878), raising its lifetime plan one tier. Answers
 * `{ plan: 'pro' | 'business' | 'scale' | 'agency', codes, maxCodes }`, or a refusal
 * with `code` (`AppsumoRedeemError`): 400 for `invalid`, 409 for the rest.
 * Not found while redemption is off here (`appsumoRedemptionEnabled`).
 */
export async function POST(request: NextRequest) {
  if (!appsumoRedemptionEnabled()) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
  if (authResult instanceof NextResponse) return authResult;
  const { userId } = authResult;

  // Codes carry 80 random bits, so guessing is hopeless anyway; this keeps it from being tried.
  const limit = rateLimit(`appsumo-redeem:${userId}`, 10, 10 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: 'Too many attempts. Try again in a few minutes.', code: 'rate_limited' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } }
    );
  }

  const body = (await request.json().catch(
    // error-reporting: log-only — a malformed body reads as no code, which the page explains.
    () => null
  )) as { code?: unknown } | null;
  try {
    const { plan, codes } = await redeemAppsumoCode(userId, body?.code);
    return NextResponse.json({ plan: publicPlanId(plan), codes, maxCodes: PLANS.lifetime.maxCodes });
  } catch (error) {
    if (error instanceof AppsumoRedeemError) {
      // error-reporting: log-only — a refusal the page explains (used, refunded, over the limit).
      return NextResponse.json(
        { error: 'This AppSumo code cannot be redeemed', code: error.reason },
        { status: error.reason === 'invalid' ? 400 : 409 }
      );
    }
    return serverErrorResponse(error, 'api.appsumo.redeem', {
      distinctId: userId,
      body: { error: 'Failed to redeem the code' },
    });
  }
}
