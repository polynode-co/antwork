import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshPinterestToken, getPinterestApiBaseUrl } from '@/lib/platforms/pinterest/token';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');

    // Use authenticated user ID
    const userId = authenticatedUserId;

    if (!accountId || !workspaceId) {
      return NextResponse.json(
        { error: 'Missing accountId or workspaceId' },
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
    if (accountData?.workspaceId !== workspaceId || accountData?.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

    if (accountData?.platform !== 'pinterest') {
      return NextResponse.json(
        { error: 'Account is not a Pinterest account' },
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

    // Refresh token if needed (only if refresh token exists)
    if (account.refreshToken) {
      try {
        await refreshPinterestToken(account);
        // Re-fetch account to get updated token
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
        console.error('Error refreshing Pinterest token:', error);
        // Continue with current token - will fail if token is invalid
      }
    }

    const apiBaseUrl = getPinterestApiBaseUrl();

    // Fetch boards from Pinterest API
    // Include privacy=ALL to get all boards regardless of privacy setting
    const boardsResponse = await fetch(`${apiBaseUrl}/v5/boards?privacy=ALL&page_size=100`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${account.accessToken}`,
        'Content-Type': 'application/json',
      },
    });

    if (!boardsResponse.ok) {
      const errorText = await boardsResponse.text();
      console.error(`Failed to fetch Pinterest boards (${boardsResponse.status}):`, errorText);
      
      let errorMessage = `Failed to fetch boards: ${errorText}`;
      try {
        const errorData = JSON.parse(errorText || '{}');
        if (errorData.code === 2 || errorData.code === 3 || boardsResponse.status === 401 || boardsResponse.status === 403) {
          errorMessage = 'Pinterest authentication failed. Please reconnect your Pinterest account.';
        }
      } catch {
        // error-reporting: log-only — probes a body that may not be JSON; the raw
        // text is used instead
        // If we can't parse the error, use the original message
      }
      
      return NextResponse.json(
        { error: errorMessage },
        { status: boardsResponse.status }
      );
    }

    const boardsData = await boardsResponse.json();
    
    // Pinterest API v5 returns boards in different formats - check both items array and direct array
    const boards = boardsData.items || boardsData || [];
    
    // Handle pagination - fetch all boards if there's a bookmark
    const allBoards = Array.isArray(boards) ? [...boards] : [];
    let bookmark = boardsData.bookmark;
    
    while (bookmark && Array.isArray(boards) && boards.length > 0) {
      const nextPageResponse = await fetch(`${apiBaseUrl}/v5/boards?bookmark=${encodeURIComponent(bookmark)}`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${account.accessToken}`,
          'Content-Type': 'application/json',
        },
      });
      
      if (nextPageResponse.ok) {
        const nextPageData = await nextPageResponse.json();
        const nextBoards = nextPageData.items || nextPageData || [];
        if (Array.isArray(nextBoards) && nextBoards.length > 0) {
          allBoards.push(...nextBoards);
          bookmark = nextPageData.bookmark;
        } else {
          bookmark = undefined;
        }
      } else {
        bookmark = undefined;
      }
    }

    // Format boards for response
    const formattedBoards = allBoards.map((board: { id: string; name?: string; description?: string }) => ({
      id: board.id,
      name: board.name || 'Unnamed Board',
      description: board.description || '',
    }));

    return NextResponse.json({
      boards: formattedBoards,
    });

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.pinterest.boards', {
      body: {
        error: 'Failed to fetch boards',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
