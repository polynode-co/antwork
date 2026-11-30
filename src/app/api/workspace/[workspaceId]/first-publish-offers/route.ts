import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { isFirstPublish } from '@/lib/routines/autopilot-offer';
import { secondNetworkOffer } from '@/lib/posts/second-network-offer';

export const dynamic = 'force-dynamic';

const MAX_IDS = 10;

/**
 * GET /api/workspace/[workspaceId]/first-publish-offers?postIds=a,b
 *
 * The offers that follow the workspace's first published posts, in the order
 * they are made: `secondNetwork` (#3626, flagged: `second-network-offer.ts`),
 * then `autopilot` (#2640: true when there is no routine yet). Asked by the
 * composer once a send is live, and by the post page of a published post.
 *
 * 200: { autopilot: boolean, secondNetwork: SecondNetworkOffer | null }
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
    if (postIds.length === 0) return NextResponse.json({ autopilot: false, secondNetwork: null });

    const db = getAdminDb();
    const workspaceDoc = await db.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    if (!roleIn(workspaceDoc.data(), userId)) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });

    const [autopilot, second] = await Promise.all([
      isFirstPublish(db, workspaceId, postIds),
      secondNetworkOffer(db, workspaceId, postIds, userId),
    ]);
    return NextResponse.json({ autopilot, secondNetwork: second.offer });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.first_publish_offers', {
      body: { error: 'Failed to check.' },
      distinctId: userId,
      workspaceId,
    });
  }
}
