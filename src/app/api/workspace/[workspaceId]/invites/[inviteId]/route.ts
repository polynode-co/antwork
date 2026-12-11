import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { revokeInvite } from '@/lib/workspaces/invites';

export const dynamic = 'force-dynamic';

/**
 * DELETE /api/workspace/[workspaceId]/invites/[inviteId]: revoke a pending
 * invite. Whoever may invite: any member, or on Agency the owner and admins.
 */
export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string; inviteId: string }> }
) {
  let userId: string | undefined;
  const { workspaceId, inviteId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request, { checkRevoked: true });
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    if (!(await revokeInvite(workspaceId, userId, inviteId))) {
      return NextResponse.json({ error: 'not_found', code: 'not_found' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.invites.revoke', {
      body: { error: 'Failed to revoke the invite.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
