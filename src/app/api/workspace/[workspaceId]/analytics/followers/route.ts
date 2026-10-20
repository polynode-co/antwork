import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { loadFollowerSeries } from '@/lib/metrics/follower-series';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/** Same bound as the performance route: the window sizes the read. */
const MAX_WINDOW_DAYS = 730;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Follower count per connected account over a window, from the daily
 * `account_metric_snapshots` (see `src/lib/metrics/follower-snapshots.ts`).
 *
 * A sibling of `/analytics/performance` rather than part of it: followers are
 * per account and exist before anything is published, and a failure here
 * should cost one panel, not the page.
 *
 * Query params: from/to (YYYY-MM-DD, inclusive, required), platform, accountId.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceDoc = await adminDb.collection('workspaces').doc(params.workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceData = workspaceDoc.data();
    if (workspaceData?.ownerId !== userId && !workspaceData?.members?.includes(userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const search = request.nextUrl.searchParams;
    const from = search.get('from') ?? '';
    const to = search.get('to') ?? '';
    const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5;
    if (!DAY.test(from) || !DAY.test(to) || !(span >= 0) || span > MAX_WINDOW_DAYS) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 });
    }

    const accounts = await loadFollowerSeries(
      params.workspaceId,
      { fromKey: from, toKey: to },
      { platform: search.get('platform') || undefined, accountId: search.get('accountId') || undefined },
    );
    return NextResponse.json({ window: { from, to }, accounts });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.followers', {
      distinctId: userId,
      body: { error: 'Failed to load followers' },
    });
  }
}
