import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { publicSocialAccount } from '@/lib/socials/public-account';
import { withoutDeletedWorkspaces } from '@/lib/socials/deleted-workspace-accounts';

export const dynamic = 'force-dynamic';

/**
 * GET /api/socials/owned
 *
 * Every account the caller pays for (`ownerId`), in any workspace that is not
 * deleted and any billing state, without credentials. It is what the billing hints read: the
 * allowance is per payer, so "N more free" and the paywall's swap list count
 * across workspaces. A member pays for nothing and gets an empty list.
 *
 * 200: { accounts }
 */
export async function GET(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const snap = await getAdminDb().collection('social_accounts').where('ownerId', '==', userId).get();
    const docs = await withoutDeletedWorkspaces(userId, snap.docs);
    return NextResponse.json({ accounts: docs.map((d) => publicSocialAccount(d.id, d.data())) });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.owned', {
      body: { error: 'Failed to load social accounts.' },
      distinctId: userId,
    });
  }
}
