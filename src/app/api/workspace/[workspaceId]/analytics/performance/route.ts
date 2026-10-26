import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { buildWorkspacePerformance, parsePerformanceRange } from '@/lib/metrics/performance';
import { ownerHasAnalytics } from '@/lib/billing/analytics-access';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Per-platform performance for the analytics page.
 *
 * Replaces `/analytics/timeseries`, which read `daily_metrics` rollups. Those
 * are a day behind by construction (the cron only ever computes yesterday while
 * the route asked through today, so the last point of every series was a
 * structural zero), lumpy by refresh tier, blank for anything past the 30-day
 * refresh horizon, and writable by a seed script. This reads lifetime
 * `platformMetrics` instead, which match what the user sees on the platform.
 *
 * Query params:
 *   - from/to  (YYYY-MM-DD) — posts published in this window, inclusive. Takes
 *              precedence over `days`. A window is two dates rather than a day
 *              count so a shared or bookmarked URL keeps meaning the same thing
 *              tomorrow.
 *   - days     (number, default 30, max 730) — fallback when from/to are absent
 *   - platform  (optional) — restrict to one platform
 *   - accountId (optional) — restrict to one connected account. Narrower than
 *              `platform`, and wins over it when both are given.
 *   - limit    (number, default 200, max 500)
 *   - compare  ('1') — also summarise the equally-long preceding window, so a
 *              card can show its change. One read over the doubled range, since
 *              both cohorts have to be built by the same capability table or
 *              the delta compares two different definitions of the same field.
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a person.
  let userId: string | undefined;
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceId = params.workspaceId;

    const workspaceDoc = await adminDb.collection('workspaces').doc(workspaceId).get();
    if (!workspaceDoc.exists) {
      return NextResponse.json({ error: 'Workspace not found' }, { status: 404 });
    }
    const workspaceData = workspaceDoc.data();
    const isOwner = workspaceData?.ownerId === userId;
    const isMember = workspaceData?.members?.includes(userId);
    if (!isOwner && !isMember) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }
    // Free on the plans has no analytics; the page shows the upgrade instead.
    if (!(await ownerHasAnalytics(workspaceData?.ownerId))) {
      return NextResponse.json(
        { error: 'Analytics are part of Pro and Business', code: 'analytics_requires_upgrade' },
        { status: 402 }
      );
    }

    const searchParams = request.nextUrl.searchParams;
    const platform = searchParams.get('platform') || undefined;
    const accountId = searchParams.get('accountId') || undefined;
    const limit = parseInt(searchParams.get('limit') || '200', 10);
    const compare = searchParams.get('compare') === '1';

    const range = parsePerformanceRange(searchParams);
    if (!range) {
      return NextResponse.json({ error: 'Invalid date range' }, { status: 400 });
    }
    const { from, to } = range;

    const performance = await buildWorkspacePerformance(workspaceId, {
      from,
      to,
      platform,
      accountId,
      limit,
      compare,
    });

    // What each day earned lives in `/analytics/series`: a different question
    // with its own reads, so a failure there costs the charts and not this.
    return NextResponse.json(performance);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.performance', {
      distinctId: userId,
      body: { error: 'Failed to build workspace performance' },
    });
  }
}
