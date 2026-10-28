import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { bestTimesFor } from '@/lib/best-times/server';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * GET /api/workspace/[workspaceId]/best-times?accountId=&tz=
 *
 * One account's best times to post (lib/best-times), for the composer's
 * suggested times and the Analytics card. `tz` is the viewer's zone; the
 * workspace's, then UTC, otherwise.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceDoc = await adminDb.collection('workspaces').doc(params.workspaceId).get();
    const workspace = workspaceDoc.data();
    if (!workspace) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    if (!roleIn(workspace, userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const accountId = request.nextUrl.searchParams.get('accountId');
    if (!accountId) return NextResponse.json({ error: 'accountId is required' }, { status: 400 });
    const account = (await adminDb.collection('social_accounts').doc(accountId).get()).data();
    if (!account || account.workspaceId !== params.workspaceId) {
      return NextResponse.json({ error: 'Account not found in this workspace' }, { status: 404 });
    }

    const bestTimes = await bestTimesFor(
      params.workspaceId,
      { id: accountId, platform: account.platform },
      request.nextUrl.searchParams.get('tz') ?? undefined,
    );
    return NextResponse.json({ bestTimes });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.best_times', {
      distinctId: userId,
      body: { error: 'Failed to compute best times' },
    });
  }
}
