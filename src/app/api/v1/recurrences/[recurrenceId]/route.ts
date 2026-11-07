import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';
import { recurrenceBody, recurrenceRefusal } from '@/lib/api-v1/recurrence';
import { getRecurrence, setRecurrenceStatus } from '@/lib/posts/recurrence/store';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * `PATCH /api/v1/recurrences/{recurrenceId}` `{status: "active" | "paused"}`:
 * pause a repeat or evergreen post, or resume it. Resuming a repeat whose
 * time passed picks the next step of its rhythm from now.
 */
async function handlePatch(request: NextRequest, { params }: { params: Promise<{ recurrenceId: string }> }) {
  let ownerId: string | undefined;
  try {
    const auth = await authenticateApiV1(request, { scope: 'publish' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const body = (await request
      .json()
      // error-reporting: log-only — an unparsable body is the caller's, answered below.
      .catch(() => null)) as { status?: unknown } | null;
    if (body?.status !== 'active' && body?.status !== 'paused') {
      return apiError(400, 'invalid_request_error', 'invalid_body', '`status` must be "active" or "paused".', 'status', headers);
    }
    const { recurrenceId } = await params;
    const view = await getRecurrence(recurrenceId);
    if (!view || !(await isWorkspaceMember(ownerId, view.workspaceId))) {
      return recurrenceRefusal({ kind: 'recurrence_not_found' }, headers);
    }
    const outcome = await setRecurrenceStatus({ id: recurrenceId, actorId: ownerId, workspaceId: view.workspaceId, status: body.status });
    if (!outcome.ok) return recurrenceRefusal(outcome.refusal, headers);
    return NextResponse.json(outcome.recurrence ? recurrenceBody(outcome.recurrence) : null, { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.recurrences.status', ownerId);
  }
}

export const PATCH = withApiRequestAnalytics('PATCH /v1/recurrences/{recurrenceId}', handlePatch);
