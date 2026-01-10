import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshPinterestToken, getPinterestApiBaseUrl } from '@/lib/platforms/pinterest/token';
import type { SocialAccount } from '@/types/database';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

export async function GET(request: NextRequest) {
  try {
    const searchParams = request.nextUrl.searchParams;
    const accountId = searchParams.get('accountId');
    const workspaceId = searchParams.get('workspaceId');
    const userId = searchParams.get('userId');

    if (!accountId || !workspaceId || !userId) {
      return NextResponse.json(
        { error: 'Missing accountId, workspaceId, or userId' },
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
      
      // Check if this is a token mismatch error (production token with sandbox API or vice versa)
      let errorMessage = `Failed to fetch boards: ${errorText}`;
      try {
        const errorData = JSON.parse(errorText || '{}');
        const isSandbox = apiBaseUrl.includes('sandbox');
        if (errorData.code === 2 || errorData.code === 3 || boardsResponse.status === 401 || boardsResponse.status === 403) {
          if (isSandbox) {
            errorMessage = 'Pinterest account was connected to production but you are using sandbox API. Please reconnect your Pinterest account in this environment.';
          } else {
            errorMessage = 'Pinterest account was connected to sandbox but you are using production API. Please reconnect your Pinterest account.';
          }
        }
      } catch {
        // If we can't parse the error, use the original message
      }
      
      return NextResponse.json(
        { error: errorMessage, code: 'TOKEN_MISMATCH' },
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
    console.error('Error fetching Pinterest boards:', error);
    return NextResponse.json(
      { 
        error: 'Failed to fetch boards',
        details: error instanceof Error ? error.message : 'Unknown error'
      },
      { status: 500 }
    );
  }
}
