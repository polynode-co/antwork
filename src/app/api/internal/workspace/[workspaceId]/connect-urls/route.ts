import { NextRequest, NextResponse } from 'next/server';
import { verifyGoogleOidcRequest } from '@/lib/oidc-auth';
import { serverErrorResponse } from '@/lib/api-error';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { buildConnectLinks } from '@/lib/connections/connect-links';
import { connectAccountLimit } from '@/lib/connections/connect-account-limit';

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
 * 200:  { urls, copyUrls?, alreadyConnected, notConnected, comingSoon, requirements, expiresAt, accounts, accountLimit? }
 *       `accountLimit`: the owner's plan is full (`connectAccountLimit`), with the upgrade and the swap (#2698).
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
    const [links, accountLimit] = await Promise.all([
      buildConnectLinks(body.actorId, workspaceId, {
        client: typeof body.clientName === 'string' ? body.clientName : null,
        copyLinks: true,
      }),
      // Fails open: the links still answer, and the connect's own pre-check
      // still refuses at the limit (`connect-limit-precheck.ts`).
      connectAccountLimit(workspaceId, body.actorId).catch((error) => {
        // error-reporting: log-only — a read for a hint; the connect route enforces the limit.
        console.warn('[connect-urls] account limit unavailable:', error instanceof Error ? error.message : error);
        return null;
      }),
    ]);
    return NextResponse.json({ ...links, ...(accountLimit ? { accountLimit } : {}) });
  } catch (error) {
    return serverErrorResponse(error, 'api.internal.connect_urls', {
      body: { error: 'Failed to build connection URLs.' },
      workspaceId,
    });
  }
}
