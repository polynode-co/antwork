import { NextRequest, NextResponse } from 'next/server';
import { serverErrorResponse } from '@/lib/api-error';
import { getAdminDb } from '@/lib/firebase-admin';
import { verifyAuthOrRespond } from '@/lib/api-auth';
import type { PostMetrics } from '@/types/database';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Returns workspace daily engagement series for the chart.
 *
 * Source: workspaces/{workspaceId}/daily_metrics/{YYYY-MM-DD} — these docs
 * hold the *real* per-day engagement deltas computed by the daily-rollup
 * cron from metrics_history snapshots, NOT post-publish-day attribution.
 *
 * Query params:
 *   - days  (number, default 30, max 365) — how many trailing days to return
 */
export async function GET(request: NextRequest, props: { params: Promise<{ workspaceId: string }> }) {
  // Hoisted above the try so the catch can attribute the failure to a
  // person. An `$exception` with no distinctId cannot be joined to the
  // user, their plan, or the session replay that produced it.
  let userId: string | undefined;
  const params = await props.params;
  try {
    const authResult = await verifyAuthOrRespond(request);
    if (authResult instanceof NextResponse) return authResult;
    userId = authResult.userId;

    const workspaceId = params.workspaceId;

    // Verify user has access to this workspace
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
    const days = Math.min(
      Math.max(parseInt(searchParams.get('days') || '30', 10), 1),
      365
    );

    // Build the date range (inclusive end = today UTC)
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const startDate = new Date(today);
    startDate.setUTCDate(startDate.getUTCDate() - (days - 1));
    const startKey = startDate.toISOString().split('T')[0];
    const endKey = today.toISOString().split('T')[0];

    // Read all daily_metrics docs in the range
    const snap = await adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('daily_metrics')
      .where('date', '>=', startKey)
      .where('date', '<=', endKey)
      .get();

    type DayDoc = {
      date: string;
      platforms?: Record<string, PostMetrics>;
      totals?: PostMetrics;
    };
    const byDate = new Map<string, DayDoc>();
    snap.docs.forEach((doc) => {
      const data = doc.data() as DayDoc;
      if (data.date) byDate.set(data.date, data);
    });

    // Discover all platforms that appear in the range so the chart can build
    // a stable column set even on days with no data.
    const platformSet = new Set<string>();
    byDate.forEach((d) => {
      Object.keys(d.platforms || {}).forEach((p) => platformSet.add(p));
    });
    const platforms = Array.from(platformSet).sort();

    // Build a fully-padded daily series so the chart never has gaps,
    // plus aggregate range-level totals (per platform and overall) so the
    // analytics page can render scorecards and the platform breakdown table
    // from this single API call.
    const series: Array<{
      date: string;
      platforms: Record<string, PostMetrics>;
      totals: PostMetrics;
    }> = [];

    const platformTotals: Record<string, PostMetrics> = {};
    const rangeTotals: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };

    const addInto = (target: PostMetrics, src: PostMetrics) => {
      target.likes = (target.likes ?? 0) + (src.likes ?? 0);
      target.comments = (target.comments ?? 0) + (src.comments ?? 0);
      target.shares = (target.shares ?? 0) + (src.shares ?? 0);
      target.impressions = (target.impressions ?? 0) + (src.impressions ?? 0);
      if (src.saves != null) target.saves = (target.saves ?? 0) + src.saves;
      if (src.clicks != null) target.clicks = (target.clicks ?? 0) + src.clicks;
      if (src.reach != null) target.reach = (target.reach ?? 0) + src.reach;
      if (src.bookmarks != null) target.bookmarks = (target.bookmarks ?? 0) + src.bookmarks;
    };

    const cursor = new Date(startDate);
    while (cursor <= today) {
      const key = cursor.toISOString().split('T')[0];
      const day = byDate.get(key);
      const platformBucket: Record<string, PostMetrics> = {};
      platforms.forEach((p) => {
        const m =
          day?.platforms?.[p] ??
          ({ likes: 0, comments: 0, shares: 0, impressions: 0 } as PostMetrics);
        platformBucket[p] = m;

        // Accumulate per-platform range totals
        if (!platformTotals[p]) {
          platformTotals[p] = { likes: 0, comments: 0, shares: 0, impressions: 0 };
        }
        addInto(platformTotals[p], m);
      });
      const dayTotals =
        day?.totals ??
        ({ likes: 0, comments: 0, shares: 0, impressions: 0 } as PostMetrics);
      addInto(rangeTotals, dayTotals);

      series.push({
        date: key,
        platforms: platformBucket,
        totals: dayTotals,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    return NextResponse.json({
      workspaceId,
      days,
      startDate: startKey,
      endDate: endKey,
      platforms,
      series,
      platformTotals,
      rangeTotals,
    });
  } catch (error) {
    return serverErrorResponse(error, 'api.workspace.analytics_timeseries', {
      distinctId: userId,
      body: {
        error: 'Failed to load analytics timeseries',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
    });
  }
}
