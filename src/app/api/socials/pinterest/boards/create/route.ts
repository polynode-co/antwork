import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { getPinterestApiBaseUrl, refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';

const adminDb = getAdminDb();

export async function POST(request: NextRequest) {
  try {
    // Verify authentication
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) {
      return authResult;
    }
    const authenticatedUserId = authResult.userId;

    const body = await request.json();
    const { workspaceId, accountId, name, description, privacy } = body;

    // Use authenticated user ID
    const userId = authenticatedUserId;

    if (!workspaceId || !accountId || !name) {
      return NextResponse.json(
        { error: 'Missing required fields: workspaceId, accountId, or name' },
        { status: 400 }
      );
    }

    // Fetch the social account to get the access token
    const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();

    if (!accountDoc.exists) {
      return NextResponse.json(
        { error: 'Pinterest account not found' },
        { status: 404 }
      );
    }

    const accountData = accountDoc.data();
    const account: SocialAccount = {
      id: accountDoc.id,
      ...accountData,
      connectedAt: accountData?.connectedAt?.toDate(),
      lastSyncAt: accountData?.lastSyncAt?.toDate(),
      expiresAt: accountData?.expiresAt?.toDate(),
    } as SocialAccount;

    // Verify ownership
    if (account.workspaceId !== workspaceId || account.ownerId !== userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 403 }
      );
    }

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

    const accessToken = account.accessToken;
    if (!accessToken) {
      return NextResponse.json(
        { error: 'Pinterest access token not found. Please reconnect your account.' },
        { status: 401 }
      );
    }

    const apiBaseUrl = getPinterestApiBaseUrl();

    // Create board via Pinterest API
    const createBoardResponse = await fetch(`${apiBaseUrl}/v5/boards`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: name.trim(),
        description: description?.trim() || '',
        privacy: privacy || 'PUBLIC',
      }),
    });

    if (!createBoardResponse.ok) {
      const errorText = await createBoardResponse.text();
      console.error(`Failed to create Pinterest board (${createBoardResponse.status}):`, errorText);
      return NextResponse.json(
        { error: `Failed to create board: ${errorText}` },
        { status: createBoardResponse.status }
      );
    }

    const boardData = await createBoardResponse.json();

    // Format board for response
    const formattedBoard = {
      id: boardData.id,
      name: boardData.name || 'Unnamed Board',
      description: boardData.description || '',
    };

    return NextResponse.json({ board: formattedBoard });

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.pinterest.board_create', {
      body: {
        error: 'Failed to create Pinterest board',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
