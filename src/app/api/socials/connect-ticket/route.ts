import { NextRequest, NextResponse } from 'next/server';
import { verifyIdToken } from '@/lib/firebase-admin';
import { isWorkspaceMember } from '@/lib/workspace-access';
import { mintConnectTicket } from '@/lib/socials/connect-ticket';
import { serverErrorResponse } from '@/lib/api-error';

/** Firestore auto-ids, and nothing that could carry a path or a host. */
const WORKSPACE_ID = /^[A-Za-z0-9]{1,40}$/;

/**
 * POST /api/socials/connect-ticket  { workspaceId }
 *
 * Trades the caller's Firebase ID token, sent in the Authorization header, for
 * a two-minute ticket that the `/api/socials/<platform>/connect` routes accept
 * in their URL. See `lib/socials/connect-ticket.ts` for why the ID token must
 * not travel in that URL itself.
 *
 * The ID token is checked for revocation here, so a disabled or signed-out
 * user cannot get a ticket; membership is checked here and again on connect.
 */
export async function POST(request: NextRequest) {
  const header = request.headers.get('authorization') ?? '';
  const idToken = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!idToken) {
    return NextResponse.json({ error: 'Sign-in required' }, { status: 401 });
  }

  let uid: string;
  try {
    uid = (await verifyIdToken(idToken, true)).uid;
  } catch {
    // error-reporting: log-only — a rejected ID token (expired, revoked, or a
    // disabled user) is the check working, and returning 401 is the outcome.
    return NextResponse.json({ error: 'Invalid or expired sign-in' }, { status: 401 });
  }

  try {
    // error-reporting: log-only — an unparseable body is answered by the
    // workspace check below, which is the same 400 either way.
    const body = await request.json().catch(() => ({}));
    const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : '';
    if (!WORKSPACE_ID.test(workspaceId)) {
      return NextResponse.json({ error: 'Missing workspaceId' }, { status: 400 });
    }
    if (!(await isWorkspaceMember(uid, workspaceId))) {
      return NextResponse.json({ error: 'Not a member of this workspace' }, { status: 403 });
    }
    const ticket = mintConnectTicket(uid, workspaceId);
    if (!ticket) throw new Error('MCP_CONNECT_SECRET is not configured');
    return NextResponse.json({ ticket });
  } catch (error) {
    return serverErrorResponse(error, 'api.socials.connect_ticket', {
      distinctId: uid,
      body: { error: 'Could not start the connection' },
    });
  }
}
