import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { createPinterestBoard, PinterestBoardCreateError } from '@/lib/platforms/pinterest/boards';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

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
    if (account.workspaceId !== workspaceId || !(await isWorkspaceMember(userId, workspaceId))) {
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

    try {
      const board = await createPinterestBoard(accessToken, { name, description, privacy });
      return NextResponse.json({ board });
    } catch (error) {
      // error-reporting: log-only — Pinterest refusing the board (duplicate
      // name, expired token) is shown to the user, not a defect of ours.
      // Anything else is rethrown to the serverErrorResponse below.
      if (!(error instanceof PinterestBoardCreateError)) throw error;
      console.error(`Failed to create Pinterest board (${error.status}):`, error.message);
      return NextResponse.json({ error: error.message }, { status: error.status });
    }

  } catch (error) {
    return serverErrorResponse(error, 'api.socials.pinterest.board_create', {
      body: {
        error: 'Failed to create Pinterest board',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
