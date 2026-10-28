import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { serializeWorkspace } from '@/lib/api-v1/serialize';
import { editWorkspace, WORKSPACE_EDIT_FIELDS } from '@/lib/workspaces/update-workspace';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `PATCH /api/v1/workspaces/{id}` — the workspace's identity (`name`,
 * `website`, `logoUrl`) and settings (`timezone`, `preferredTimes`,
 * `tagOutboundLinks`). Only the fields sent change; `""` or `null` clears a
 * website or logo, `""` clears the timezone.
 *
 * `editWorkspace`, the function the web app and MCP `update_workspace` call:
 * the same rules, and the same write (which bumps `brandVersion`), so an edit
 * the connector refuses is refused here too.
 *
 * Deleting a workspace is not on the API at all: it cancels every scheduled
 * post in it, and stays a deliberate step in the web app.
 */
async function handlePatch(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'write' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { workspaceId } = await params;

    const workspace = await resolveWorkspace(ownerId, workspaceId);
    if (!workspace.ok) {
      return apiError(404, 'invalid_request_error', 'workspace_not_found', `No workspace \`${workspaceId}\` on this account.`, undefined, headers);
    }

    const body = (await request
      .json()
      // error-reporting: log-only — a body that will not parse is the caller's
      // mistake, answered by the 400 below.
      .catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', 'Body must be a JSON object.', undefined, headers);
    }
    const fields = WORKSPACE_EDIT_FIELDS.map((f) => `\`${f}\``).join(', ');
    const unknown = Object.keys(body).find((k) => !(WORKSPACE_EDIT_FIELDS as readonly string[]).includes(k));
    if (unknown) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `Unknown field \`${unknown}\`. This endpoint takes ${fields}.`, unknown, headers);
    }

    const result = await editWorkspace(workspaceId, body);
    if (!result.ok) {
      if (result.code === 'no_fields') {
        return apiError(400, 'invalid_request_error', 'invalid_body', `Send at least one of ${fields}.`, undefined, headers);
      }
      return apiError(400, 'invalid_request_error', result.code, result.message, result.param, headers);
    }
    return NextResponse.json(serializeWorkspace(workspaceId, result.data ?? {}), { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.update', ownerId);
  }
}

export const PATCH = withApiRequestAnalytics('PATCH /v1/workspaces/{workspaceId}', handlePatch);
