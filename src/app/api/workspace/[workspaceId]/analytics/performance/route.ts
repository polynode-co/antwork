import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import { buildWorkspacePerformance } from '@/lib/metrics/performance';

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
 *   - days     (number, default 30, max 365) — posts published in this window
 *   - platform (optional) — restrict to one platform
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

    const searchParams = request.nextUrl.searchParams;
    const days = Math.min(Math.max(parseInt(searchParams.get('days') || '30', 10), 1), 365);
    const platform = searchParams.get('platform') || undefined;
    const limit = parseInt(searchParams.get('limit') || '200', 10);
    const compare = searchParams.get('compare') === '1';

    // Inclusive of today, unlike the rollup route this replaces — there is no
    // cron in the path, so a post published an hour ago is already reportable.
    const to = new Date();
    const from = new Date(to);
    from.setUTCDate(from.getUTCDate() - (days - 1));
    from.setUTCHours(0, 0, 0, 0);

    const performance = await buildWorkspacePerformance(workspaceId, {
      from,
      to,
      platform,
      limit,
      compare,
    });

    return NextResponse.json(performance);
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics.performance', {
      distinctId: userId,
      body: { error: 'Failed to build workspace performance' },
    });
  }
}
