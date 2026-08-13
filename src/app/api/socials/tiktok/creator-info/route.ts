import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshTikTokToken } from '@/lib/platforms/tiktok/token';
import {
  fetchTikTokCreatorInfo,
  TikTokCreatorInfoError,
} from '@/lib/platforms/tiktok/creator-info';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

/**
 * The creator's current TikTok posting options, for the compose sidebar.
 *
 * TikTok requires the privacy picker to be populated from this call rather than
 * hardcoded, and requires the creator to choose from it every time — a private
 * account is never offered "Everyone", and an app that has not passed TikTok's
 * audit is only offered "Only me". The answer is short-lived and rate-limited
 * (20 calls/min), so it is fetched per compose session and never cached to
 * disk.
 */

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const userId = authResult.userId;

    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');

    if (!accountId || !workspaceId) {
      return NextResponse.json(
        { error: 'Missing accountId or workspaceId' },
        { status: 400 }
      );
    }

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
    }

    const accountData = accountDoc.data();

    if (accountData?.workspaceId !== workspaceId || accountData?.ownerId !== userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    if (accountData?.platform !== 'tiktok') {
      return NextResponse.json(
        { error: 'Account is not a TikTok account' },
        { status: 400 }
      );
    }

    let account: SocialAccount = {
      id: accountDoc.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate(),
      lastSyncAt: accountData?.lastSyncAt?.toDate(),
      expiresAt: accountData?.expiresAt?.toDate(),
    } as SocialAccount;

    // TikTok access tokens last 24h while the stored `expiresAt` is the
    // refresh token's year-long expiry (see docs/TIKTOK_EXPIRATION_FIX.md), so
    // the stored date says nothing about whether this token still works.
    // Refresh first when we can; `refreshTikTokToken` mutates `account` in
    // place with the new token.
    if (account.refreshToken) {
      try {
        await refreshTikTokToken(account);
        const updated = await adminDb.collection('social_accounts').doc(accountId).get();
        account = {
          id: updated.id,
          ...updated.data(),
          connectedAt: updated.data()?.connectedAt?.toDate(),
          lastSyncAt: updated.data()?.lastSyncAt?.toDate(),
          expiresAt: updated.data()?.expiresAt?.toDate(),
        } as SocialAccount;
      } catch (refreshError) {
        // error-reporting: log-only — proceed with the stored token. It may
        // still be inside its 24h window, and the creator_info call below
        // reports the real answer either way.
        console.warn(
          'Could not refresh the TikTok token before creator_info:',
          refreshError instanceof Error ? refreshError.message : refreshError
        );
      }
    }

    const info = await fetchTikTokCreatorInfo(account);
    return NextResponse.json(info);
  } catch (error) {
    // TikTok's own refusals are answers, not faults: rate limits, a
    // disconnected account, an app that has not passed audit. They carry a
    // message written for the user, so return it rather than filing an issue.
    if (error instanceof TikTokCreatorInfoError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode && error.statusCode >= 400 ? error.statusCode : 502 }
      );
    }
    return serverErrorResponse(error, 'api.socials.tiktok.creator_info', {
      body: { accountId: request.nextUrl.searchParams.get('accountId') },
    });
  }
}
