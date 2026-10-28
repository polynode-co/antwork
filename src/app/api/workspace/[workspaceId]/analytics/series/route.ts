import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { loadWorkspaceSeries } from '@/lib/metrics/account-series';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * One year. The read covers the window AND the equally long one before it,
 * plus a week of baseline, so this bounds it at a little over two years of
 * snapshots, the same ceiling the performance route allows under `compare`.
 */
const MAX_WINDOW_DAYS = 366;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Per-account daily series for the analytics page: followers gained and every
 * post counter earned per day, for the window and the one before it. See
 * `src/lib/metrics/account-series.ts`.
 *
 * A sibling of `/analytics/performance`, which lists posts and their lifetime
 * totals: the two answer different questions ("what did each post do" vs
 * "what happened each day"), and a failure here should cost the charts, not
 * the post table.
 *
 * Query params: from/to (YYYY-MM-DD, inclusive, required). No account filter:
 * the whole workspace is one cached read, and the page narrows it locally.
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
    if (!roleIn(workspaceData, userId)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    // Free on the plans has no analytics; the page shows the upgrade instead.
    if (!(await ownerHasAnalytics(workspaceData?.ownerId))) {
      return NextResponse.json(
        { error: 'Analytics are part of Pro and Business', code: 'analytics_requires_upgrade' },
        { status: 402 }
      );
    }

    const search = request.nextUrl.searchParams;
    const from = search.get('from') ?? '';
    const to = search.get('to') ?? '';
    const span = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 864e5;
    if (!DAY.test(from) || !DAY.test(to) || !(span >= 0) || span >= MAX_WINDOW_DAYS) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 });
    }

    const series = await loadWorkspaceSeries(params.workspaceId, { fromKey: from, toKey: to });
    return NextResponse.json(series);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.series', {
      distinctId: userId,
      body: { error: 'Failed to load analytics series' },
    });
  }
}
