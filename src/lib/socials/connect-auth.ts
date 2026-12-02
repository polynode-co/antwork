import { NextResponse } from 'next/server';
import { CONNECT_PARAM, RECONNECT_PARAM, parseConnectIntent, parseReconnectTarget } from '@/lib/connections/connect-intent';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';
import { markConnectOrigin } from '@/lib/socials/connect-origin';
import { verifyConnectTicket } from '@/lib/socials/connect-ticket';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { resolveClientLinkToken } from '@/lib/client-links/client-links';

/**
 * Who is allowed to start a social-connect OAuth flow, and for which
 * workspace.
 *
 * Every `/api/socials/<platform>/connect` route used to read `userId` and
 * `workspaceId` straight from the query string and redirect to the provider
 * on trust, so anyone could drive them for any workspace. This resolves the principal
 * from one of three sources and NOTHING else:
 *
 *   - a valid signed MCP connect token (the MCP server is the authority),
 *   - a web connect ticket (`connect-ticket.ts`), which the browser got by
 *     presenting its Firebase ID token in a header. The ID token itself never
 *     rides in this URL: request URLs are logged, and it signs in as the user,
 *   - or a client link (`lib/client-links/`) with the `connect` scope, passed
 *     as `clientToken`. The client has no Antwork login, so the principal is
 *     the workspace OWNER, who pays for the account, and `clientLinkId` goes
 *     into the signed OAuth state so the callback records
 *     `connectedBy: client:<id>` (`connectActorId`). The link's own checks
 *     (live, the scope, the owner still on Agency) are the authorization.
 *
 * For the first two it then confirms the uid owns or belongs to the target workspace. The
 * query-string `userId` is never trusted; it is only read for the pre-auth
 * 400 so an obviously malformed link fails fast.
 */

export type ConnectPrincipal = {
  userId: string;
  workspaceId: string;
  surface: 'mcp' | 'web' | 'client_link';
  /** Set for a client link: the state carries it to the callback. */
  clientLinkId?: string;
};

export type ConnectAuthResult =
  | { ok: true; principal: ConnectPrincipal }
  | { ok: false; status: 400 | 401 | 403; error: string };

export async function resolveConnectPrincipal(
  searchParams: URLSearchParams
): Promise<ConnectAuthResult> {
  const clientToken = searchParams.get('clientToken');
  if (clientToken) {
    const link = await resolveClientLinkToken(clientToken, 'connect');
    if (!link || !link.ownerId) {
      return { ok: false, status: 403, error: 'This client link no longer works' };
    }
    return {
      ok: true,
      principal: { userId: link.ownerId, workspaceId: link.workspaceId, surface: 'client_link', clientLinkId: link.id },
    };
  }

  const mcpClaims = verifyMcpConnectToken(searchParams.get('mcpToken'));

  if (mcpClaims) {
    // The MCP token already binds uid+wid under HMAC; still confirm the
    // membership, so a stale token for a workspace the user has left cannot
    // attach to it.
    if (!(await isWorkspaceMember(mcpClaims.uid, mcpClaims.wid))) {
      return { ok: false, status: 403, error: 'Not a member of this workspace' };
    }
    return { ok: true, principal: { userId: mcpClaims.uid, workspaceId: mcpClaims.wid, surface: 'mcp' } };
  }

  const workspaceId = searchParams.get('workspaceId');
  if (!workspaceId) {
    return { ok: false, status: 400, error: 'Missing workspaceId' };
  }
  const ticket = verifyConnectTicket(searchParams.get('ticket'));
  // A ticket for another workspace is refused like no ticket at all: it was
  // minted for one target, after a membership check on that target.
  if (!ticket || ticket.wid !== workspaceId) {
    return { ok: false, status: 401, error: 'Sign-in required' };
  }
  const uid = ticket.uid;

  if (!(await isWorkspaceMember(uid, workspaceId))) {
    return { ok: false, status: 403, error: 'Not a member of this workspace' };
  }

  return { ok: true, principal: { userId: uid, workspaceId, surface: 'web' } };
}

/** Firestore auto-ids, and nothing that could carry a path or a host. */
const WORKSPACE_ID = /^[A-Za-z0-9]{1,40}$/;

/**
 * The response for a refused connect.
 *
 * A 401 is someone who is simply not signed in here. One way to get
 * one is an MCP connect link opened after its token expired: the panel stays
 * in the chat, so the link is still there to click, and the route used to
 * answer it with a bare JSON "Sign-in required" page and no way on. Send them
 * to sign in and land on the workspace's connections page with
 * `?connect=<platform>`, so the connect they clicked starts again by itself
 * instead of leaving them to find the button. The platform comes from the
 * route's own path and is allowlisted; the workspace id is only used to build
 * a path on our own host, and that page checks membership itself.
 *
 * A link from an AI's chat also leaves the `mcp` connect-origin cookie, so the
 * restarted connect still ends on the "go back to your AI" screen.
 *
 * A reconnect link (`reauthenticate=true&accountId=…`) also carries
 * `?reconnect=<accountId>`, so the restart is that account's reconnect, not a
 * new connect (`RECONNECT_PARAM` in `connect-intent.ts`). Only with a platform:
 * the account is matched to it on the page.
 *
 * 400 and 403 stay JSON: a malformed link or a workspace the user is not in
 * has nothing to recover to.
 */
export function connectAuthFailureResponse(
  auth: Extract<ConnectAuthResult, { ok: false }>,
  url: { pathname: string; searchParams: URLSearchParams }
): NextResponse {
  const { searchParams } = url;
  const workspaceId = searchParams.get('workspaceId');
  if (auth.status === 401 && workspaceId && WORKSPACE_ID.test(workspaceId)) {
    const platform = parseConnectIntent(/\/api\/socials\/([^/]+)\/connect\/?$/.exec(url.pathname)?.[1]);
    const query = new URLSearchParams();
    if (platform) {
      query.set(CONNECT_PARAM, platform);
      const reconnect = searchParams.get('reauthenticate') === 'true'
        ? parseReconnectTarget(searchParams.get('accountId'))
        : null;
      if (reconnect) query.set(RECONNECT_PARAM, reconnect);
    }
    const qs = query.toString();
    const returnUrl = `/workspace/${workspaceId}/connections${qs ? `?${qs}` : ''}`;
    const response = NextResponse.redirect(
      `${process.env.APP_URL}/login?returnUrl=${encodeURIComponent(returnUrl)}`
    );
    return searchParams.get('mcpToken') ? markConnectOrigin(response, 'mcp') : response;
  }
  return NextResponse.json({ error: auth.error }, { status: auth.status });
}
