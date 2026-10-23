import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { listMembers } from '@/lib/workspaces/invites';

export const dynamic = 'force-dynamic';

/**
 * GET /api/workspace/[workspaceId]/members
 *
 * The workspace's members (owner first) and its pending invites, for any
 * member. 200: { members, invites, ownerId }.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const result = await listMembers(workspaceId, userId);
    if (!result) return NextResponse.json({ error: 'not_found', code: 'not_found' }, { status: 404 });
    return NextResponse.json(result);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.members.list', {
      body: { error: 'Failed to load members.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
