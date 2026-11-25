import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { paidPlanOf } from '@/lib/billing/entitlements';
import { referralSummary } from '@/lib/referrals/referral-credit';

/**
 * GET /api/user/referrals → `{ link, referred, earned: [{currency, amount}], earning, partner }`
 *
 * The billing page's referral card: the signed-in user's referral link
 * (`antwork.io/?ref=<uid>`, read at signup by `record-referral.ts`), how many
 * people signed up through it, the credit it has earned (minor units, per
 * currency), and whether it earns now (`earning`: a paying customer).
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;
    const [user, summary] = await Promise.all([
      getAdminDb().collection('users').doc(userId).get(),
      referralSummary(userId),
    ]);
    const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
    const data = user.data();
    return NextResponse.json({
      link: `${base}/?ref=${userId}`,
      ...summary,
      earning: Boolean(data?.stripeCustomerId && paidPlanOf(data)),
      // A partner (#3401) also has the partner page, linked from the card.
      partner: Boolean((data?.partner as { slug?: unknown } | undefined)?.slug),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.user.referrals', {
      distinctId: userId,
      body: { error: 'Failed to read referrals' },
    });
  }
}
