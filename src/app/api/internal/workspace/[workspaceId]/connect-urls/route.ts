import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { buildConnectLinks } from '@/lib/connections/connect-links';

/**
 * POST /api/internal/workspace/[workspaceId]/connect-urls
 *
 * Called by the agent service (OIDC auth) for MCP `get_connection_urls`:
 * `buildConnectLinks` (`src/lib/connections/connect-links.ts`), the builder
 * `GET /api/v1/workspaces/{id}/connect-urls` answers from, signed for the
 * actor. `accounts` rides along so the agent's connection stamps reuse it;
 * the agent signs their avatars and adds its stamps and `nextStep`.
 *
 * Body: { actorId, clientName? } — `clientName`, the asking assistant, goes in the links.
 * 200:  { urls, copyUrls?, alreadyConnected, notConnected, comingSoon, requirements, expiresAt, accounts }
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await props.params;
  if (!(await verifyGoogleOidcRequest())) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    const body = (await request.json()) as { actorId?: unknown; clientName?: unknown };
    if (typeof body.actorId !== 'string' || !body.actorId) {
      // error-reporting: log-only — a malformed request from the agent, refused with a code.
      return NextResponse.json({ error: 'invalid_arguments', message: 'actorId is required.' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(body.actorId, workspaceId))) {
      return NextResponse.json({ error: 'Actor is not a member of this workspace' }, { status: 403 });
    }
    return NextResponse.json(
      await buildConnectLinks(body.actorId, workspaceId, {
        client: typeof body.clientName === 'string' ? body.clientName : null,
        copyLinks: true,
      })
    );
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.connect_urls', {
      body: { error: 'Failed to build connection URLs.' },
      workspaceId,
    });
  }
}
