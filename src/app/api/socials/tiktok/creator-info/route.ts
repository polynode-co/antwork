import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { TikTokCreatorInfoError } from '@/lib/platforms/tiktok/creator-info';
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server';
import { TIKTOK_LAST_SETTINGS_FIELD } from '@/lib/platforms/tiktok/last-settings';
import { tiktokLastUsed } from '@/lib/platforms/tiktok/post-settings';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * The creator's current TikTok posting options, for the compose sidebar.
 *
 * TikTok requires the privacy picker to be populated from this call rather than
 * hardcoded, and requires the creator to choose from it every time — a private
 * account is never offered "Everyone", and an app that has not passed TikTok's
 * audit is only offered "Only me". The answer is short-lived and rate-limited
 * (20 calls/min), so it is fetched per compose session and never cached to
 * disk.
 *
 * `lastSettings` is the account's last answers that still apply to this
 * creator (null when none): the panel's "Use my last settings" fills them on
 * a press, never on its own.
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

    if (accountData?.workspaceId !== workspaceId || !(await isWorkspaceMember(userId, workspaceId))) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    if (accountData?.platform !== 'tiktok') {
      return NextResponse.json(
        { error: 'Account is not a TikTok account' },
        { status: 400 }
      );
    }

    const info = await loadTikTokCreatorInfo(accountId, accountData, { fresh: true });
    const lastSettings = tiktokLastUsed(accountData?.[TIKTOK_LAST_SETTINGS_FIELD], info);
    return NextResponse.json({ ...info, lastSettings });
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
