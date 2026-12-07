import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAdminToken } from '@/lib/admin-auth';
import { getAdminDb } from '@/lib/firebase-admin';
import { REVIEW_BONUSES_COLLECTION } from '@/lib/billing/review-bonus';

/**
 * Operator view of the review bonuses (`billing/review-bonus.ts`): who got
 * the extra trial days, for a review on which site, and the link they gave,
 * newest first. External reviews are self-reported, so this is the list to
 * spot-check; in-app testimonials are in `/api/admin/testimonials`, keyed by
 * the same user id. Requires `ADMIN_API_TOKEN`.
 */

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  if (!verifyAdminToken(request)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  try {
    const snapshot = await getAdminDb()
      .collection(REVIEW_BONUSES_COLLECTION)
      .orderBy('grantedAt', 'desc')
      .limit(200)
      .get();
    return NextResponse.json({
      count: snapshot.size,
      reviewBonuses: snapshot.docs.map((doc) => {
        const data = doc.data();
        return {
          id: doc.id,
          ...data,
          grantedAt: data.grantedAt?.toDate?.().toISOString() ?? null,
          trialEndsBefore: data.trialEndsBefore?.toDate?.().toISOString() ?? null,
          trialEndsAfter: data.trialEndsAfter?.toDate?.().toISOString() ?? null,
        };
      }),
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.admin.review_bonuses.list', {
      body: { error: 'list_failed' },
      fingerprint: 'review_bonus:admin_list_failed',
    });
  }
}
