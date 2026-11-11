import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { buildConnectLinks } from '@/lib/connections/connect-links';
import { connectAccountLimit } from '@/lib/connections/connect-account-limit';
import { withApiRequestAnalytics } from '@/lib/api-v1/request-analytics';

/**
 * `GET /api/v1/workspaces/{id}/connect-urls` — a link per platform that
 * connects (or reconnects) an account to this workspace.
 *
 * `buildConnectLinks` (`src/lib/connections/connect-links.ts`), the builder
 * behind MCP `get_connection_urls` too, signed for the key's owner. OAuth
 * itself happens in the browser of whoever opens the link, and the token works
 * for 15 minutes, so mint links when a person is about to use them rather than
 * storing them. Disconnecting stays in the web app: it can change what the
 * account is billed.
 */
async function handleGet(
  request: NextRequest,
  { params }: { params: Promise<{ workspaceId: string }> },
) {
  let ownerId: string | undefined;

  try {
    const auth = await authenticateApiV1(request, { scope: 'read' });
    if (!auth.ok) return auth.response;
    ownerId = auth.principal.ownerId;
    const headers = rateLimitHeaders(auth.rateLimit);
    const { workspaceId } = await params;

    const workspace = await resolveWorkspace(ownerId, workspaceId);
    if (!workspace.ok) {
      return apiError(404, 'invalid_request_error', 'workspace_not_found', `No workspace \`${workspaceId}\` on this account.`, undefined, headers);
    }

    const [links, accountLimit] = await Promise.all([
      buildConnectLinks(ownerId, workspaceId),
      // As MCP's get_connection_urls (#2698); fails open, the connect route enforces the limit.
      connectAccountLimit(workspaceId, ownerId).catch((error) => {
        // error-reporting: log-only — a read for a hint; the connect route enforces the limit.
        console.warn('[v1 connect-urls] account limit unavailable:', error instanceof Error ? error.message : error);
        return null;
      }),
    ]);
    return NextResponse.json(
      {
        object: 'connect_urls',
        workspaceId,
        urls: links.urls,
        alreadyConnected: links.alreadyConnected,
        notConnected: links.notConnected,
        requirements: links.requirements,
        expiresAt: links.expiresAt,
        // How the last day's attempts ended, as MCP's get_connection_urls has it.
        ...(links.connectAttempts ? { connectAttempts: links.connectAttempts } : {}),
        ...(accountLimit ? { accountLimit } : {}),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.connect_urls', ownerId);
  }
}

export const GET = withApiRequestAnalytics('GET /v1/workspaces/{workspaceId}/connect-urls', handleGet);
