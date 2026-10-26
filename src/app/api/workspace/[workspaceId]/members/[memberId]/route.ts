import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { removeMember } from '@/lib/workspaces/invites';
import { captureServer } from '@/lib/server-analytics';
import { EVENTS } from '@/lib/events';

export const dynamic = 'force-dynamic';

const STATUS = { not_found: 404, forbidden: 403, owner: 409 } as const;

/**
 * DELETE /api/workspace/[workspaceId]/members/[memberId]
 *
 * The owner removing a member, or a member leaving (`memberId` is themselves).
 * The owner cannot be removed or leave: the workspace and its bill are theirs.
 * Accounts a member connected stay, billed to the owner as they always were.
 */
export async function DELETE(
  request: NextRequest,
  props: { params: Promise<{ workspaceId: string; memberId: string }> }
) {
  let userId: string | undefined;
  const { workspaceId, memberId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const result = await removeMember(workspaceId, userId, memberId);
    if (!result.ok) {
      // error-reporting: log-only — a refusal with a code the Members section words
      return NextResponse.json({ error: result.code, code: result.code }, { status: STATUS[result.code] });
    }

    const leaving = memberId === userId;
    await captureServer(userId, leaving ? EVENTS.WORKSPACE_LEFT : EVENTS.WORKSPACE_MEMBER_REMOVED, {
      workspace_id: workspaceId,
      is_owner: !leaving,
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.members.remove', {
      body: { error: 'Failed to remove the member.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
