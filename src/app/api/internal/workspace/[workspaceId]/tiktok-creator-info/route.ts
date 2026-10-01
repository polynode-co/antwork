import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { TikTokCreatorInfoError } from '@/lib/platforms/tiktok/creator-info';
import { loadTikTokCreatorInfo } from '@/lib/platforms/tiktok/creator-info-server';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/tiktok-creator-info
 *
 * Internal endpoint called by the agent service (OIDC auth) so the MCP post
 * card can show the creator the same TikTok audience options the composer
 * does. TikTok requires those options to come from this call, per post, and
 * the creator to pick one themselves — the card is where they do it.
 *
 * Body: { accountId: string }
 * 200: TikTokCreatorInfo
 * 502: { error: 'tiktok_creator_info_unavailable', message } — TikTok refused.
 */
export async function POST(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string }> },
) {
  const params = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { accountId } = await request.json();
    if (!accountId || typeof accountId !== 'string') {
      return NextResponse.json({ error: 'accountId is required' }, { status: 400 });
    }

    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
    const data = accountDoc.data();
    if (!accountDoc.exists || data?.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Account not found in this workspace' }, { status: 404 });
    }
    if (data?.platform !== 'tiktok') {
      return NextResponse.json({ error: 'Account is not a TikTok account' }, { status: 400 });
    }

    try {
      return NextResponse.json(await loadTikTokCreatorInfo(accountId, data));
    } catch (error) {
      // error-reporting: log-only — TikTok's own refusals (rate limit,
      // disconnected account, unaudited app) are answers relayed to the card;
      // anything else is rethrown to the outer handler, which reports it.
      // Matched by name as well: a class thrown in one server chunk can fail
      // `instanceof` in another.
      const isTikTokRefusal =
        error instanceof TikTokCreatorInfoError ||
        (error instanceof Error && error.name === 'TikTokCreatorInfoError');
      if (!isTikTokRefusal) throw error;
      return NextResponse.json(
        { error: 'tiktok_creator_info_unavailable', message: (error as Error).message },
        { status: 502 },
      );
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.tiktok_creator_info', {
      body: { error: 'Failed to load TikTok creator info' },
    });
  }
}
