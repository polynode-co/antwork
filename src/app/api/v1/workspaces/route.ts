import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiServerError } from '@/lib/api-v1/errors';
import { listWorkspaces } from '@/lib/api-v1/workspace';
import { serializeWorkspace } from '@/lib/api-v1/serialize';

/**
 * `GET /api/v1/workspaces` — the workspaces this key's owner has.
 *
 * Until now a `workspaceId` was only visible on an account or a post, so a
 * caller with two workspaces had to create a post to learn the id that
 * creating a post needs. Same `usable()` rule as `resolveWorkspace`: a
 * soft-deleted workspace is not listed, because nothing can be posted to it.
 *
 * Not paged: an owner has a handful of workspaces, and `/accounts` set the
 * precedent of returning a small owner-scoped set whole.
 */
export async function GET(request: NextRequest) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;

    const workspaces = (await listWorkspaces(ownerId)).map((row) => serializeWorkspace(row.id, row.data));
    return NextResponse.json({ object: 'list', workspaces }, { headers: rateLimitHeaders(auth.rateLimit) });
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.list', ownerId);
  }
}
