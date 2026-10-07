import { verifyIdToken } from '@/lib/firebase-admin';
import { verifyMcpConnectToken } from '@/lib/mcp-connect-token';
import { isWorkspaceMember } from '@/lib/workspace-access';

/**
 * Who is allowed to start a social-connect OAuth flow, and for which
 * workspace.
 *
 * Every `/api/socials/<platform>/connect` route used to read `userId` and
 * `workspaceId` straight from the query string and redirect to the provider
 * on trust, so anyone could drive them for any workspace. This resolves the principal
 * from one of two sources and NOTHING else:
 *
 *   - a valid signed MCP connect token (the MCP server is the authority), or
 *   - a Firebase ID token, checked for revocation so a disabled or
 *     signed-out user is refused, whose uid is taken as authoritative.
 *
 * Then it confirms the uid owns or belongs to the target workspace. The
 * query-string `userId` is never trusted; it is only read for the pre-auth
 * 400 so an obviously malformed link fails fast.
 */

export type ConnectPrincipal = {
  userId: string;
  workspaceId: string;
  surface: 'mcp' | 'web';
};

export type ConnectAuthResult =
  | { ok: true; principal: ConnectPrincipal }
  | { ok: false; status: 400 | 401 | 403; error: string };

export async function resolveConnectPrincipal(
  searchParams: URLSearchParams
): Promise<ConnectAuthResult> {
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
  const token = searchParams.get('token');
  if (!workspaceId) {
    return { ok: false, status: 400, error: 'Missing workspaceId' };
  }
  if (!token) {
    return { ok: false, status: 401, error: 'Sign-in required' };
  }

  let uid: string;
  try {
    // checkRevoked: a token minted before the user was disabled or before a
    // session revoke is rejected here, which a plain decode would still honour
    // for up to an hour.
    const decoded = await verifyIdToken(token, true);
    uid = decoded.uid;
  } catch {
    // error-reporting: log-only — a rejected ID token (expired, revoked, or a
    // disabled user) is the check working, and returning 401 is the outcome.
    return { ok: false, status: 401, error: 'Invalid or expired sign-in' };
  }

  if (!(await isWorkspaceMember(uid, workspaceId))) {
    return { ok: false, status: 403, error: 'Not a member of this workspace' };
  }

  return { ok: true, principal: { userId: uid, workspaceId, surface: 'web' } };
}
