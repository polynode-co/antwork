import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiServerError } from '@/lib/api-v1/errors';
import { serializeAccount } from '@/lib/api-v1/serialize';

/**
 * `GET /api/v1/accounts` — the connected accounts this key can post to.
 *
 * The first call any integration makes, because `POST /api/v1/posts` takes
 * account IDs and there is no other way to learn them. `tokenHealth` rides
 * along so a caller can see a dead connection before a post fails on it
 * rather than after.
 *
 * Filtered in memory rather than with a second `where`, which would need a
 * composite index for a query that returns a handful of rows.
 */
export async function GET(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    const url = new URL(request.url);
    const workspaceId = url.searchParams.get('workspaceId');
    const platform = url.searchParams.get('platform');

    const snap = await getAdminDb()
      .collection('social_accounts')
      .where('ownerId', '==', ownerId)
      .get();

    const accounts = snap.docs
      .map(d => ({ id: d.id, data: d.data() as Record<string, unknown> }))
      .filter(row => !workspaceId || row.data.workspaceId === workspaceId)
      .filter(row => !platform || row.data.platform === platform)
      .map(row => serializeAccount(row.id, row.data))
      .sort((a, b) => a.platform.localeCompare(b.platform) || a.name.localeCompare(b.name));

    return NextResponse.json({ object: 'list', accounts }, { headers: rateLimitHeaders(auth.rateLimit) });
  } catch (error) {
    return apiServerError(error, 'api.v1.accounts.list', ownerId);
  }
}
