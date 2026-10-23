import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { editWorkspace, WORKSPACE_EDIT_FIELDS } from '@/lib/workspaces/update-workspace';

/**
 * POST /api/internal/workspace/[workspaceId]/update-workspace
 *
 * Called by the agent service (OIDC auth) for MCP `update_workspace` once
 * `WORKSPACE_WRITES_VIA_NEXT` is on. The edit is `editWorkspace`
 * (`src/lib/workspaces/update-workspace.ts`), the same function the web's
 * `PATCH /api/workspace/[workspaceId]` and `PATCH /api/v1/workspaces/{id}` call.
 *
 * Body: { actorId, name?, website?, logoUrl?, timezone?, preferredTimes?, tagOutboundLinks? }
 * 200:  { updatedFields, workspace } — `workspace` in MCP's `_workspace_block` shape.
 * 400:  { error: <code>, message, param?, reason?, value? } — a field the rules refuse.
 *       The agent words it as `update_workspace` always has.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.actorId !== 'string' || !body.actorId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId is required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }

    const input = Object.fromEntries(WORKSPACE_EDIT_FIELDS.filter((f) => f in body).map((f) => [f, body[f]]));
    const result = await editWorkspace(workspaceId, input);
    if (!result.ok) {
      const { ok: _ok, code, ...rest } = result;
      // error-reporting: log-only — a field the rules refuse; the model is told which.
      return NextResponse.json({ error: code, ...rest }, { status: 400 });
    }
    return NextResponse.json({ updatedFields: result.updatedFields, workspace: result.workspace });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.update_workspace', {
      body: { error: 'Failed to update the workspace.' },
      workspaceId,
    });
  }
}
