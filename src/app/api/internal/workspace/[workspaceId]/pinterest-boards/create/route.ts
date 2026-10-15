import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { ensureValidToken } from '@/lib/platforms/common/token-utils';
import { refreshPinterestToken } from '@/lib/platforms/pinterest/token';
import { createPinterestBoard, PinterestBoardCreateError } from '@/lib/platforms/pinterest/boards';
import type { SocialAccount } from '@/types/database';

const adminDb = getAdminDb();

/**
 * POST /api/internal/workspace/[workspaceId]/pinterest-boards/create
 *
 * Internal endpoint called by the agent service (OIDC auth) so an MCP draft
 * can be pinned to a board that does not exist yet, the way the composer's
 * "Create board" dialog does it. The Pinterest call is the same helper that
 * dialog's route uses (`createPinterestBoard`).
 *
 * Body: { accountId: string, name: string }
 * 200: { board: { id, name, description } }
 * 502: { error: 'pinterest_board_create_failed', message, reconnect } —
 *      Pinterest refused; `message` carries its reason (e.g. a duplicate name).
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
    const { accountId, name } = await request.json();
    if (!accountId || typeof accountId !== 'string') {
      return NextResponse.json({ error: 'accountId is required' }, { status: 400 });
    }
    if (typeof name !== 'string' || !name.trim()) {
      return NextResponse.json({ error: 'name is required' }, { status: 400 });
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

    let token: string | undefined;
    try {
      token = await ensureValidToken(account, 'pinterest', refreshPinterestToken);
    } catch (error) {
      // error-reporting: log-only — an expired or revoked Pinterest grant is
      // relayed to the model as a reconnect, not a defect.
      console.warn('[internal/pinterest-boards/create] token refresh failed:', error instanceof Error ? error.message : error);
    }
    if (!token) {
      return NextResponse.json(
        {
          error: 'pinterest_board_create_failed',
          message: 'Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.',
          reconnect: true,
        },
        { status: 502 },
      );
    }

    try {
      const board = await createPinterestBoard(token, { name });
      return NextResponse.json({ board });
    } catch (error) {
      // error-reporting: log-only — Pinterest refusing the board (duplicate
      // name, expired token) is relayed to the model as a code, not a defect.
      // Anything else is rethrown to the serverErrorResponse below.
      if (!(error instanceof PinterestBoardCreateError)) throw error;
      console.warn('[internal/pinterest-boards/create] Pinterest refused:', error.status, error.message);
      return NextResponse.json(
        {
          // A machine code in `error` is what the agent's client reads as a
          // refusal to relay, rather than a failure to flatten.
          error: 'pinterest_board_create_failed',
          message: error.isAuthFailure
            ? 'Pinterest did not accept this account’s token. The user needs to reconnect Pinterest.'
            : `Pinterest did not create the board${error.reason ? `: ${error.reason}` : '.'}`,
          reconnect: error.isAuthFailure,
        },
        { status: 502 },
      );
    }
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.pinterest_board_create', {
      body: { error: 'Failed to create Pinterest board' },
    });
  }
}
