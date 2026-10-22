import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { serializeAccount } from '@/lib/api-v1/serialize';
import { createDraftContext, fetchBoards, platformSettingFields } from '@/lib/posts/draft-input';

/**
 * `GET /api/v1/accounts/{id}` — one account, plus what a post to it can set.
 *
 * `settings` is the platform's per-post fields (the composer's settings panel,
 * from `postSettings` in `platform-rules.json`). On Pinterest, `boards` is the
 * account's live board list, through the same `fetchBoards` the MCP drafting
 * path uses: a pin goes to a board, and this is where its id comes from. A
 * lookup Pinterest refuses does not fail the read; `boards` is null and
 * `boardsError` says why, with `reconnect` when the token is the problem.
 *
 * An account someone else owns answers 404, not 403.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ accountId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);

    const { accountId } = await params;
    const snap = await getAdminDb().collection('social_accounts').doc(accountId).get();
    const data = snap.exists ? (snap.data() as Record<string, unknown>) : undefined;
    if (!data || data.ownerId !== ownerId) {
      return apiError(
        404,
        'invalid_request_error',
        'account_not_found',
        `No social account \`${accountId}\` on this account.`,
        undefined,
        headers,
      );
    }

    const account = serializeAccount(accountId, data);
    const extra: Record<string, unknown> = { settings: platformSettingFields(account.platform) };
    if (account.platform === 'pinterest') {
      const info = await fetchBoards(createDraftContext(account.workspaceId), { ...data, id: accountId });
      extra.boards = info.boards;
      if (info.boardsError) {
        extra.boardsError = info.boardsError;
        extra.reconnect = Boolean(info.reconnect);
      }
    }

    return NextResponse.json({ ...account, ...extra }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.get', ownerId);
  }
}
