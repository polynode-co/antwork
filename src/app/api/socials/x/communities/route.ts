import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshXToken, isXTokenExpired } from '@/lib/platforms/x/token';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Search X Communities by keyword.
 * Uses GET /2/communities/search endpoint.
 */
export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');
    const query = searchParams.get('query');

    if (!accountId || !workspaceId || !query) {
      return NextResponse.json(
        { error: 'Missing accountId, workspaceId, or query' },
        { status: 400 }
      );
    }

    // Fetch the social account
    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();

    if (!accountDoc.exists) {
      return NextResponse.json(
        { error: 'Social account not found' },
        { status: 404 }
      );
    }

    const accountData = accountDoc.data();

    // Verify ownership and platform
    if (accountData?.workspaceId !== workspaceId || accountData?.ownerId !== authenticatedUserId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    if (accountData?.platform !== 'x') {
      return NextResponse.json(
        { error: 'Account is not an X account' },
        { status: 400 }
      );
    }

    const account: SocialAccount = {
      id: accountDoc.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate(),
      lastSyncAt: accountData?.lastSyncAt?.toDate(),
      expiresAt: accountData?.expiresAt?.toDate(),
    } as SocialAccount;

    // Refresh token if expired
    if (isXTokenExpired(account) && account.refreshToken) {
      try {
        await refreshXToken(account);
        const updatedAccountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
        const updatedAccountData = updatedAccountDoc.data();
        if (updatedAccountData) {
          account.accessToken = updatedAccountData.accessToken as string;
        }
      } catch (error) {
        // error-reporting: log-only — an expired or revoked refresh token is a
        // product outcome, not a defect here. NOTE there is no "401 path that
        // performs the real refresh", which is what this comment used to claim:
        // the request below simply proceeds with the existing token and, if the
        // platform rejects it, the handler returns a reconnect message to the
        // user. Nothing retries and nothing writes an account flag.
        console.error('Error refreshing X token:', error);
      }
    }

    // Search communities via X API v2
    const url = new URL('https://api.x.com/2/communities/search');
    url.searchParams.set('query', query);
    url.searchParams.set('community.fields', 'id,name,description,member_count,created_at');

    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
      },
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`Failed to search X communities (${response.status}):`, errorText);

      if (response.status === 401 || response.status === 403) {
        return NextResponse.json(
          { error: 'X authentication failed. Please reconnect your X account.' },
          { status: response.status }
        );
      }

      return NextResponse.json(
        { error: `Failed to search communities: ${errorText}` },
        { status: response.status }
      );
    }

    const data = await response.json();
    const communities = (data.data || []).map((c: { id: string; name?: string; description?: string; member_count?: number }) => ({
      id: c.id,
      name: c.name || 'Unnamed Community',
      description: c.description || '',
      memberCount: c.member_count || 0,
    }));

    return NextResponse.json({ communities });

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.x.communities', {
      body: {
        error: 'Failed to search communities',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
