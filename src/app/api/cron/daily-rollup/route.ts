import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';
import { verifyCloudSchedulerRequest } from '@/lib/cron-auth';
import type { PostMetrics } from '@/types/database';

export const dynamic = 'force-dynamic';

const adminDb = getAdminDb();

/**
 * Daily metrics rollup endpoint.
 *
 * Called by Cloud Scheduler once per day (e.g. 00:05 UTC) AFTER the regular
 * metrics refresh has run for the previous day. For each workspace, this
 * computes engagement that actually happened on yesterday by diffing
 * yesterday's metrics_history snapshots against the day before, then writes
 * a single rollup doc per workspace at:
 *
 *   workspaces/{workspaceId}/daily_metrics/{YYYY-MM-DD}
 *
 * The dashboard chart reads from these rollups instead of summing post
 * lifetime metrics by publish date — so the timeline reflects real activity
 * per day, not where the posts were originally published.
 */
export async function GET(request: NextRequest) {
  try {
    if (!(await verifyCloudSchedulerRequest())) {
      return NextResponse.json(
        { error: 'Unauthorized - must be called from Cloud Scheduler' },
        { status: 401 }
      );
    }

    const searchParams = request.nextUrl.searchParams;

    // Allow override of the target date for backfills (?date=YYYY-MM-DD).
    // Default: yesterday in UTC.
    // Pass ?days=N to backfill the last N days (ending at targetDate or yesterday).
    let targetDate: string;
    const dateParam = searchParams.get('date');
    if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      targetDate = dateParam;
    } else {
      const yesterday = new Date();
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      targetDate = yesterday.toISOString().split('T')[0];
    }

    const backfillDays = Math.max(1, Math.min(parseInt(searchParams.get('days') || '1', 10) || 1, 90));
    if (backfillDays > 1) {
      const results: Array<{ date: string; workspaces: number; posts: number; error?: string }> = [];
      for (let i = backfillDays - 1; i >= 0; i--) {
        const d = new Date(targetDate + 'T00:00:00Z');
        d.setUTCDate(d.getUTCDate() - i);
        const dateKey = d.toISOString().split('T')[0];
        try {
          const inner = await runRollupForDate(dateKey);
          results.push({ date: dateKey, workspaces: inner.workspacesProcessed, posts: inner.postsProcessed });
        } catch (err) {
          results.push({ date: dateKey, workspaces: 0, posts: 0, error: err instanceof Error ? err.message : String(err) });
        }
      }
      return NextResponse.json({ success: true, backfill: true, days: backfillDays, results });
    }

    const result = await runRollupForDate(targetDate);
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error('[daily-rollup] Error:', error);
    return NextResponse.json(
      {
        error: 'Failed to compute daily rollup',
        details: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}

async function runRollupForDate(targetDate: string): Promise<{
  targetDate: string;
  prevDate: string;
  workspacesProcessed: number;
  postsProcessed: number;
  message?: string;
}> {
  const prevDate = (() => {
    const d = new Date(targetDate + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() - 1);
    return d.toISOString().split('T')[0];
  })();

  console.log(`[daily-rollup] Computing rollups for ${targetDate} (delta vs ${prevDate})`);

  const targetSnapshot = await adminDb
    .collectionGroup('metrics_history')
    .where('date', '==', targetDate)
    .get();

  if (targetSnapshot.empty) {
    return {
      targetDate,
      prevDate,
      workspacesProcessed: 0,
      postsProcessed: 0,
      message: 'No metrics_history snapshots found for target date',
    };
  }

  interface SnapshotRow {
    postId: string;
    workspaceId: string;
    platforms: Record<string, PostMetrics>;
  }

  const byWorkspace: Record<string, SnapshotRow[]> = {};
  for (const doc of targetSnapshot.docs) {
    const data = doc.data() as { workspaceId?: string; platforms?: Record<string, PostMetrics> };
    const workspaceId = data.workspaceId;
    if (!workspaceId) continue;
    const postRef = doc.ref.parent.parent;
    if (!postRef) continue;
    const row: SnapshotRow = {
      postId: postRef.id,
      workspaceId,
      platforms: data.platforms || {},
    };
    if (!byWorkspace[workspaceId]) byWorkspace[workspaceId] = [];
    byWorkspace[workspaceId].push(row);
  }

  let workspacesWritten = 0;
  let totalPostsProcessed = 0;

  for (const workspaceId of Object.keys(byWorkspace)) {
    const rows: SnapshotRow[] = byWorkspace[workspaceId];
    const platformTotals: Record<string, PostMetrics> = {};
    const totals: PostMetrics = { likes: 0, comments: 0, shares: 0, impressions: 0 };

    const prevDocs = await Promise.all(
      rows.map((row: SnapshotRow) =>
        adminDb
          .collection('posts')
          .doc(row.postId)
          .collection('metrics_history')
          .doc(prevDate)
          .get()
          .catch(() => null)
      )
    );

    rows.forEach((row: SnapshotRow, i: number) => {
      const prevSnap = prevDocs[i];
      const prevPlatforms: Record<string, PostMetrics> =
        (prevSnap?.exists ? (prevSnap.data() as { platforms?: Record<string, PostMetrics> })?.platforms : null) || {};

      for (const [platform, todayMetricsRaw] of Object.entries(row.platforms)) {
        const todayMetrics: PostMetrics = todayMetricsRaw as PostMetrics;
        const yesterdayMetrics = prevPlatforms[platform] || ({} as PostMetrics);

        const delta: PostMetrics = {
          likes: Math.max(0, (todayMetrics.likes ?? 0) - (yesterdayMetrics.likes ?? 0)),
          comments: Math.max(0, (todayMetrics.comments ?? 0) - (yesterdayMetrics.comments ?? 0)),
          shares: Math.max(0, (todayMetrics.shares ?? 0) - (yesterdayMetrics.shares ?? 0)),
          impressions: Math.max(0, (todayMetrics.impressions ?? 0) - (yesterdayMetrics.impressions ?? 0)),
        };
        if (todayMetrics.saves != null) delta.saves = Math.max(0, (todayMetrics.saves ?? 0) - (yesterdayMetrics.saves ?? 0));
        if (todayMetrics.clicks != null) delta.clicks = Math.max(0, (todayMetrics.clicks ?? 0) - (yesterdayMetrics.clicks ?? 0));
        if (todayMetrics.reach != null) delta.reach = Math.max(0, (todayMetrics.reach ?? 0) - (yesterdayMetrics.reach ?? 0));
        if (todayMetrics.bookmarks != null) delta.bookmarks = Math.max(0, (todayMetrics.bookmarks ?? 0) - (yesterdayMetrics.bookmarks ?? 0));

        const bucket =
          platformTotals[platform] ??
          ({ likes: 0, comments: 0, shares: 0, impressions: 0 } as PostMetrics);
        bucket.likes = (bucket.likes ?? 0) + (delta.likes ?? 0);
        bucket.comments = (bucket.comments ?? 0) + (delta.comments ?? 0);
        bucket.shares = (bucket.shares ?? 0) + (delta.shares ?? 0);
        bucket.impressions = (bucket.impressions ?? 0) + (delta.impressions ?? 0);
        if (delta.saves != null) bucket.saves = (bucket.saves ?? 0) + delta.saves;
        if (delta.clicks != null) bucket.clicks = (bucket.clicks ?? 0) + delta.clicks;
        if (delta.reach != null) bucket.reach = (bucket.reach ?? 0) + delta.reach;
        if (delta.bookmarks != null) bucket.bookmarks = (bucket.bookmarks ?? 0) + delta.bookmarks;
        platformTotals[platform] = bucket;

        totals.likes = (totals.likes ?? 0) + (delta.likes ?? 0);
        totals.comments = (totals.comments ?? 0) + (delta.comments ?? 0);
        totals.shares = (totals.shares ?? 0) + (delta.shares ?? 0);
        totals.impressions = (totals.impressions ?? 0) + (delta.impressions ?? 0);
      }
      totalPostsProcessed++;
    });

    const rollupRef = adminDb
      .collection('workspaces')
      .doc(workspaceId)
      .collection('daily_metrics')
      .doc(targetDate);

    await rollupRef.set(
      {
        date: targetDate,
        platforms: platformTotals,
        totals,
        postCount: rows.length,
        recordedAt: admin.firestore.Timestamp.now(),
      },
      { merge: true }
    );

    workspacesWritten++;
  }

  console.log(`[daily-rollup] Done ${targetDate}. workspaces=${workspacesWritten}, posts=${totalPostsProcessed}`);

  return {
    targetDate,
    prevDate,
    workspacesProcessed: workspacesWritten,
    postsProcessed: totalPostsProcessed,
  };
}
