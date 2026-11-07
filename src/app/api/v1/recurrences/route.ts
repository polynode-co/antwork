import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { recurrenceBody } from '@/lib/api-v1/recurrence';
import { listRecurrences } from '@/lib/posts/recurrence/store';

/**
 * `GET /api/v1/recurrences`: a workspace's repeating and evergreen posts.
 * Set one up with PUT /posts/{postId}/recurrence.
 */
async function handleGet(request: NextRequest) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const ws = await resolveWorkspace(ownerId, new URL(request.url).searchParams.get('workspaceId'));
    if (!ws.ok) return apiError(ws.code === 'workspace_not_found' ? 404 : 400, 'invalid_request_error', ws.code, ws.message, 'workspaceId', headers);
    const list = await listRecurrences(ws.workspaceId);
    return NextResponse.json({ object: 'list', recurrences: list.map(recurrenceBody) }, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.recurrences.list', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/recurrences', handleGet);
