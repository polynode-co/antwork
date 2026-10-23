import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards';
import type { SocialAccount } from '@/types/database';
import { verifyAuthAndSubscription } from '@/lib/api-auth';
import { isWorkspaceMember } from '@/lib/workspace-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Resolve the caller's Pinterest account with a fresh token, or the response
 * that refuses the request. The account must belong to this user AND this
 * workspace.
 */
async function loadOwnedPinterestAccount(
  userId: string,
  accountId: string | null | undefined,
  workspaceId: string | null | undefined,
): Promise<SocialAccount | NextResponse> {
  if (!accountId || !workspaceId) {
    return NextResponse.json({ error: 'Missing accountId or workspaceId' }, { status: 400 });
  }

  const accountDoc = await adminDb.collection('social_accounts').doc(accountId).get();
  if (!accountDoc.exists) {
    return NextResponse.json({ error: 'Social account not found' }, { status: 404 });
  }

  const accountData = accountDoc.data();
  if (accountData?.workspaceId !== workspaceId || !(await isWorkspaceMember(userId, workspaceId))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
  }
  if (accountData?.platform !== 'pinterest') {
    return NextResponse.json({ error: 'Account is not a Pinterest account' }, { status: 400 });
  }

  const account: SocialAccount = {
    id: accountDoc.id,
    ...accountData,
    connectedAt: accountData?.connectedAt?.toDate(),
    lastSyncAt: accountData?.lastSyncAt?.toDate(),
    expiresAt: accountData?.expiresAt?.toDate(),
  } as SocialAccount;

  if (account.refreshToken) {
    try {
      await refreshPinterestToken(account);
      const updated = (await adminDb.collection('social_accounts').doc(accountId).get()).data();
      if (updated) account.accessToken = updated.accessToken as string;
    } catch (error) {
      // error-reporting: log-only — an expired or revoked refresh token is a
      // product outcome, not a defect here. The request proceeds with the
      // existing token and, if Pinterest rejects it, the caller gets a
      // reconnect message. Nothing retries and nothing writes an account flag.
      console.error('Error refreshing Pinterest token:', error);
    }
  }

  return account;
}

/** Pinterest refusing us is the platform's answer, relayed with its status. */
function lookupFailureResponse(error: PinterestBoardsLookupError): NextResponse {
  return NextResponse.json({ error: error.message }, { status: error.status });
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyAuthAndSubscription(request);
    if (authResult instanceof NextResponse) return authResult;

    const searchParams = request.nextUrl.searchParams;
    const account = await loadOwnedPinterestAccount(
      authResult.userId,
      searchParams.get('accountId'),
      searchParams.get('workspaceId'),
    );
    if (account instanceof NextResponse) return account;

    try {
      const boards = await listPinterestBoards(account.accessToken);
      return NextResponse.json({ boards });
    } catch (error) {
      if (error instanceof PinterestBoardsLookupError) {
        // error-reporting: log-only — Pinterest refusing the boards call
        // (expired token, rate limit) is relayed to the user with its status.
        console.error('Failed to fetch Pinterest boards:', error.message);
        return lookupFailureResponse(error);
      }
      throw error;
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.pinterest.boards', {
      body: {
        error: 'Failed to fetch boards',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
