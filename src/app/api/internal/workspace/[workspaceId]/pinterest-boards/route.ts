import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { listPinterestBoards, PinterestBoardsLookupError } from '@/lib/platforms/pinterest/boards';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/pinterest-boards
 *
 * Internal endpoint called by the agent service (OIDC auth) so MCP can show a
 * Pinterest account's boards and let the model pin a draft to one. The board
 * lookup, pagination and token refresh stay here, next to the publisher that
 * uses the same helper, instead of being re-implemented in Python.
 *
 * Body: { accountId: string }
 * 200: { boards: [{ id, name, description }] }
 * 502: { error: 'pinterest_boards_unavailable', message, reconnect } —
 *      Pinterest refused; `reconnect` says whether the user must reconnect.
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
    if (data?.platform !== 'pinterest') {
      return NextResponse.json({ error: 'Account is not a Pinterest account' }, { status: 400 });
    }

    const account = {
      id: accountDoc.id,
      ...data,
      expiresAt: data?.expiresAt?.toDate?.() ?? data?.expiresAt,
    } as SocialAccount;

    try {
      const token = await ensureValidToken(account, 'pinterest', refreshPinterestToken);
      const boards = await listPinterestBoards(token);
      return NextResponse.json({ boards });
    } catch (error) {
      // error-reporting: log-only — Pinterest refusing the lookup (expired
      // token, rate limit) is relayed to the model as a code, not a defect.
      console.warn('[internal/pinterest-boards] lookup failed:', error instanceof Error ? error.message : error);
      const reconnect = error instanceof PinterestBoardsLookupError ? error.isAuthFailure : true;
      return NextResponse.json(
        {
          // A machine code in `error` is what the agent's client reads as a
          // refusal to relay, rather than a failure to flatten.
          error: 'pinterest_boards_unavailable',
          message: reconnect
            ? 'Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.'
            : 'Pinterest boards could not be loaded right now.',
          reconnect,
        },
        { status: 502 },
      );
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.pinterest_boards', {
      body: { error: 'Failed to load Pinterest boards' },
    });
  }
}
