import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { listWorkspacesForAgent } from '@/lib/workspaces/agent-workspace-reads';

/**
 * POST /api/internal/user/[userId]/workspaces
 *
 * Called by the agent service (OIDC auth) for MCP `list_workspaces` once
 * `WORKSPACE_READS_VIA_NEXT` is on: `listWorkspacesForAgent` in
 * `src/lib/workspaces/agent-workspace-reads.ts`. The user is the one the
 * agent authenticated; a member list is all it reads, as the tool always did.
 *
 * 200: { workspaces: [{id, name, ownerId, logoUrl, website}], defaultWorkspaceId, account }
 */
export async function POST(_request: NextRequest, props: { params: Promise<{ userId: string }> }) {
  const { userId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    return NextResponse.json(await listWorkspacesForAgent(userId));
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.user_workspaces', {
      distinctId: userId,
      body: { error: 'Failed to list workspaces.' },
    });
  }
}
