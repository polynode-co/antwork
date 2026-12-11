import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { getAdminAuth } from '@/lib/firebase-admin';
import { EmailService } from '@/services/email-service';
import { createInvite, revokeInvite } from '@/lib/workspaces/invites';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';
import { reportServerError } from '@/lib/server-error-reporting';

export const dynamic = 'force-dynamic';

const STATUS: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  invalid_email: 400,
  invalid_role: 400,
  already_member: 409,
  seats_full: 409,
  rate_limited: 429,
  teammates_require_upgrade: 402,
};

/**
 * POST /api/workspace/[workspaceId]/invites
 *
 * Invite someone by email. Any member may, except on Agency, where only the
 * owner and admins may (`forbidden`); members are free and the owner pays.
 * Body: { email, locale?, role? }: `role` ('admin' | 'editor', default editor)
 * is kept only on Agency. 201: { invite: { id, email } }.
 * Refusals answer with a `code`: invalid_email, invalid_role, forbidden, already_member, seats_full,
 * rate_limited, teammates_require_upgrade (Free has no teammates), or email_failed when the invite was made but Resend refused it
 * (the invite is revoked again, so nobody holds a seat for a mail that never came).
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const body = (await request.json().catch(() => {
      // error-reporting: log-only — a malformed body reads as empty and is refused below
      return {};
    })) as { email?: unknown; locale?: unknown; role?: unknown };
    const locale = body.locale === 'es' ? 'es' : 'en';
    const result = await createInvite({ workspaceId, inviterId: userId, email: body.email, locale, role: body.role });
    if (!result.ok) {
      // error-reporting: log-only — a refusal with a code the Members section words
      return NextResponse.json({ error: result.code, code: result.code }, { status: STATUS[result.code] ?? 400 });
    }

    const inviter = await getAdminAuth().getUser(userId);
    const base = process.env.APP_URL ?? 'https://antwork.io';
    const acceptUrl = `${base}${locale === 'es' ? '/es' : ''}/invite/${result.token}`;
    try {
      await EmailService.sendWorkspaceInvite(result.email, {
        invitedByName: inviter.displayName || inviter.email || 'A teammate',
        workspaceName: result.workspaceName,
        acceptUrl,
        locale,
      });
    } catch (error) {
      await reportServerError(error, 'api.workspace.invites.email', { distinctId: userId, properties: { workspaceId } });
      if (!result.rotated) await revokeInvite(workspaceId, userId, result.inviteId);
      return NextResponse.json({ error: 'email_failed', code: 'email_failed' }, { status: 502 });
    }

    await captureServer(userId, EVENTS.WORKSPACE_INVITE_SENT, {
      workspace_id: workspaceId,
      is_resend: result.rotated,
    });
    return NextResponse.json({ invite: { id: result.inviteId, email: result.email } }, { status: 201 });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.invites.create', {
      body: { error: 'Failed to send the invite.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
