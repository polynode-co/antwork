import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { setDefaultWorkspace } from '@/lib/workspaces/default-workspace';

/**
 * POST /api/internal/user/[userId]/default-workspace
 *
 * Called by the agent service (OIDC auth) for MCP `set_default_workspace` and
 * for `resolve_workspace_id`'s auto-promotion: `setDefaultWorkspace` in
 * `src/lib/workspaces/default-workspace.ts`, the one writer of
 * `users/<uid>.defaultWorkspaceId`. The agent has already resolved a name to
 * an id; this checks membership again, since the write is the user's account.
 *
 * Body: { workspaceId: string | null, onlyIfUnset?: boolean } — null clears.
 * 200:  { cleared: true } | { cleared: false, changed, workspaceId, name? }
 * 404:  { error: 'workspace_not_found', message } — not a workspace the user is in.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    // error-reporting: log-only — an unparseable body is refused below like a bad one.
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const raw = body?.workspaceId;
    if (!body || (raw !== null && raw !== undefined && typeof raw !== 'string')) {
      return NextResponse.json(
        { error: 'invalid_arguments', message: 'workspaceId must be a string or null.' },
        { status: 400 }
      );
    }
    const workspaceId = typeof raw === 'string' && raw.trim() ? raw.trim() : null;
    const result = await setDefaultWorkspace(userId, workspaceId, { onlyIfUnset: body.onlyIfUnset === true });
    if (!result.ok) {
      // error-reporting: log-only — a workspace the user is not in; the agent says so.
      return NextResponse.json(
        { error: result.code, message: 'Workspace not found or access denied.' },
        { status: 404 }
      );
    }
    const { ok: _ok, ...answer } = result;
    return NextResponse.json(answer);
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.default_workspace', {
      distinctId: userId,
      body: { error: 'Failed to save the default workspace.' },
    });
  }
}
