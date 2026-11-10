import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { isFirstPublish } from '@/lib/routines/autopilot-offer';

export const dynamic = 'force-dynamic';

const MAX_IDS = 10;

/**
 * GET /api/workspace/[workspaceId]/autopilot-offer?postIds=a,b
 *
 * `{ offer: true }` when the posts that just went live are the workspace's
 * first published ones and it has no routine: the composer then offers
 * Autopilot (#2640). Asked once per send, after the publish toast says live.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const postIds = (request.nextUrl.searchParams.get('postIds') ?? '')
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean)
      .slice(0, MAX_IDS);
    if (postIds.length === 0) return NextResponse.json({ offer: false });

    const db = getAdminDb();
    const workspaceDoc = await db.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    if (!roleIn(workspaceDoc.data(), userId)) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

    return NextResponse.json({ offer: await isFirstPublish(db, workspaceId, postIds) });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.autopilot_offer', {
      body: { error: 'Failed to check.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
