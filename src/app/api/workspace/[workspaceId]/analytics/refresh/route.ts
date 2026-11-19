import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { roleIn } from '@/lib/workspace-roles';
import { parsePerformanceRange } from '@/lib/metrics/performance';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';
import { manualRefreshAccounts } from '@/lib/services/metrics-refresh-service';

export const dynamic = 'force-dynamic';

/**
 * POST /api/workspace/[workspaceId]/analytics/refresh: the analytics page's
 * Refresh button.
 *
 * Re-reads, from their networks, the newest posts each account published in
 * the window, then puts each account to rest (15 minutes, LinkedIn an hour; X
 * is never read by hand). The page then loads `performance` and `series`
 * again. Rules and reasons: `refresh-cadence.ts`, "The Refresh button".
 *
 * Query params: `from` / `to` (YYYY-MM-DD) or `days`, as the performance
 * route takes them; `accountId` (optional) for one account.
 * Answers `{ accounts: ManualRefreshResult[] }`.
 */
export async function POST(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  let userId: string | undefined;
  const { workspaceId } = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceDoc = await getAdminDb().collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    const workspace = workspaceDoc.data();
    if (!roleIn(workspace, userId)) return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    if (!(await ownerHasAnalytics(workspace?.ownerId))) {
      return NextResponse.json(
        { error: 'Analytics are part of Pro and Business', code: 'analytics_requires_upgrade' },
        { status: 402 },
      );
    }

    const { searchParams } = new URL(request.url);
    const range = parsePerformanceRange(searchParams);
    if (!range) return NextResponse.json({ error: 'Invalid date range' }, { status: 400 });
    const accountId = searchParams.get('accountId') || undefined;
    const accounts = await manualRefreshAccounts(workspaceId, { accountId, from: range.from, to: range.to });
    return NextResponse.json({ accounts });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.refresh', {
      body: { error: 'Failed to refresh analytics' },
      distinctId: userId,
    });
  }
}
