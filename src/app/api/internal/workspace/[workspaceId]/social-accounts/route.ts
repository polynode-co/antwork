import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { socialAccountsForAgent } from '@/lib/workspaces/agent-workspace-reads';

/**
 * POST /api/internal/workspace/[workspaceId]/social-accounts
 *
 * Called by the agent service (OIDC auth) for MCP `list_social_accounts` once
 * `WORKSPACE_READS_VIA_NEXT` is on: `socialAccountsForAgent` in
 * `src/lib/workspaces/agent-workspace-reads.ts`. The agent signs avatars, adds
 * each `reauthUrl`, and its stamps.
 *
 * Body: { actorId }
 * 200:  { accounts, followers: {accountId: summary} }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as { actorId?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId is required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    return NextResponse.json(await socialAccountsForAgent(workspaceId));
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.social_accounts', {
      body: { error: 'Failed to list social accounts.' },
      workspaceId,
    });
  }
}
