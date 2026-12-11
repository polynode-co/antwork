import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { acceptInvite } from '@/lib/workspaces/invites';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

/**
 * POST /api/invites/accept
 *
 * Body: { token }, from the emailed `/invite/{token}` link. The signed-in email
 * must be the invited one (it is verified: `verifyAuth` refuses unverified
 * emails). 200: { workspaceId }. Refusals: invalid (unknown, revoked or used),
 * expired, wrong_email (with the invited `email`, so the page can say which
 * account to sign in with).
 */
export async function POST(request: NextRequest) {
  let userId: string | undefined;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a malformed body reads as empty and is refused below
      return {};
    })) as { token?: unknown };
    const result = await acceptInvite({ token: body.token, uid: userId, email: authResult.decodedToken.email });
    if (!result.ok) {
      // error-reporting: log-only — a refusal the invite page words
      const status =
        result.code === 'wrong_email' ? 403 : result.code === 'expired' ? 410 : result.code === 'teammates_require_upgrade' ? 402 : 404;
      return NextResponse.json({ error: result.code, code: result.code, ...(result.email ? { email: result.email } : {}) }, { status });
    }

    if (!result.alreadyMember) {
      await captureServer(userId, EVENTS.WORKSPACE_INVITE_ACCEPTED, { workspace_id: result.workspaceId, is_owner: false });
    }
    return NextResponse.json({ workspaceId: result.workspaceId });
  } catch (error) {
    return serverErrorResponse(error, 'api.invites.accept', {
      body: { error: 'Failed to accept the invite.' },
      distinctId: userId,
    });
  }
}
