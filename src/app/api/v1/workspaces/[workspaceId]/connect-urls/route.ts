import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb } from '@/lib/firebase-admin';
import { authenticateApiV1 } from '@/lib/api-v1/authenticate';
import { rateLimitHeaders } from '@/lib/api-v1/rate-limit';
import { apiError, apiServerError } from '@/lib/api-v1/errors';
import { resolveWorkspace } from '@/lib/api-v1/workspace';
import { SOCIAL_CONNECT_TTL_SECONDS, mintConnectToken } from '@/lib/mcp-connect-token';
import rules from '@/lib/platforms/common/platform-rules.json';

/** In the order MCP `get_connection_urls` lists them. */
const CONNECT_PLATFORMS = ['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest', 'bluesky'] as const;
const CONNECT_REQUIREMENTS = rules.connectRequirements as Record<string, string>;

/**
 * `GET /api/v1/workspaces/{id}/connect-urls` — a link per platform that
 * connects (or reconnects) an account to this workspace.
 *
 * The same links MCP `get_connection_urls` hands a chat, signed by
 * `mintConnectToken`, the TypeScript twin of the Python minter: the connect
 * routes verify either. OAuth itself happens in the browser of whoever opens
 * the link, and the token works for 15 minutes, so mint links when a person
 * is about to use them rather than storing them. Disconnecting stays in the
 * web app: it can change what the account is billed.
 */
export async function GET(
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

    const now = Date.now();
    const token = mintConnectToken(ownerId, workspaceId, { nowMs: now });
    const base = (process.env.APP_URL || 'https://antwork.io').replace(/\/+$/, '');
    const query = new URLSearchParams({ workspaceId, userId: ownerId, mcpToken: token }).toString();
    const urls = Object.fromEntries(CONNECT_PLATFORMS.map((p) => [p, `${base}/connect/${p}?${query}`]));

    const accounts = await getAdminDb().collection('social_accounts').where('workspaceId', '==', workspaceId).get();
    const connected = new Set(
      accounts.docs.map((d) => d.data() as Record<string, unknown>).filter((a) => a.isActive !== false).map((a) => String(a.platform)),
    );

    return NextResponse.json(
      {
        object: 'connect_urls',
        workspaceId,
        urls,
        alreadyConnected: [...connected].filter((p) => p in urls).sort(),
        notConnected: CONNECT_PLATFORMS.filter((p) => !connected.has(p)).sort(),
        requirements: Object.fromEntries(Object.entries(CONNECT_REQUIREMENTS).filter(([p]) => p in urls)),
        expiresAt: new Date(Math.floor(now / 1000) * 1000 + SOCIAL_CONNECT_TTL_SECONDS * 1000).toISOString(),
      },
      { headers },
    );
  } catch (error) {
    return apiServerError(error, 'api.v1.workspaces.connect_urls', ownerId);
  }
}
