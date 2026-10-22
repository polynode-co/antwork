import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { serializeWorkspace } from '@/lib/api-v1/serialize';
import { updateWorkspace, validateIdentity } from '@/lib/workspaces/update-workspace';

const IDENTITY_FIELDS = ['name', 'website', 'logoUrl'] as const;

/**
 * `PATCH /api/v1/workspaces/{id}` — the workspace's identity: `name`,
 * `website`, `logoUrl`. Only the fields sent change; `""` or `null` clears a
 * website or logo.
 *
 * MCP `update_workspace`'s rules (`validateIdentity`) and its write
 * (`updateWorkspace`, which bumps `brandVersion` like every identity edit), so
 * a name the connector refuses is refused here too. Settings (timezone,
 * preferred times, link tagging) are not on this endpoint yet.
 *
 * Deleting a workspace is not on the API at all: it cancels every scheduled
 * post in it, and stays a deliberate step in the web app.
 */
export async function PATCH(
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
    const unknown = Object.keys(body).find((k) => !(IDENTITY_FIELDS as readonly string[]).includes(k));
    if (unknown) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `Unknown field \`${unknown}\`. This endpoint takes ${IDENTITY_FIELDS.map((f) => `\`${f}\``).join(', ')}.`, unknown, headers);
    }
    if (!IDENTITY_FIELDS.some((f) => body[f] !== undefined)) {
      return apiError(400, 'invalid_request_error', 'invalid_body', `Send at least one of ${IDENTITY_FIELDS.map((f) => `\`${f}\``).join(', ')}.`, undefined, headers);
    }

    const identity = validateIdentity(body);
    if (!identity.ok) {
      return apiError(400, 'invalid_request_error', identity.code, identity.message, identity.param, headers);
    }

    await updateWorkspace(workspaceId, identity.updates);
    const snap = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    return NextResponse.json(serializeWorkspace(workspaceId, (snap.data() ?? {}) as Record<string, unknown>), { headers });
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.update', ownerId);
  }
}
